import { randomUUID } from 'crypto';
import type { ILessonScoreStore } from '@/lib/firebase/server';

export interface OverdueReminderSettings {
  tenantId: string;
  enabled: boolean;
  scheduleHourCairo: number; // 0..23
  scheduleDaysOfWeek: number[]; // 0=Sun..6=Sat, empty = daily
  minBalanceDue: number;
  messageTemplateAr: string;
  lastRunDate?: string;
  updatedAt?: string;
}

export const DEFAULT_OVERDUE_REMINDER_TEMPLATE =
  'ولي أمر الطالب {studentName}، نذكركم بوجود مستحقات مالية بقيمة {balanceDue} ج.م لدى {centerName}. نرجو المراجعة في أقرب وقت.';

export function defaultOverdueReminderSettings(tenantId: string): OverdueReminderSettings {
  return {
    tenantId,
    enabled: false,
    scheduleHourCairo: 10,
    scheduleDaysOfWeek: [0, 3], // الأحد والأربعاء
    minBalanceDue: 50,
    messageTemplateAr: DEFAULT_OVERDUE_REMINDER_TEMPLATE,
  };
}

export function getCairoClockParts(now = new Date()): {
  ymd: string;
  hour: number;
  weekday: number;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(now);

  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const wkStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  const wkMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { ymd: `${y}-${m}-${d}`, hour: h, weekday: wkMap[wkStr] ?? 0 };
}

export function shouldRunReminderSchedule(
  settings: OverdueReminderSettings,
  cairoNow = getCairoClockParts()
): boolean {
  if (!settings.enabled) return false;
  if (settings.scheduleHourCairo !== cairoNow.hour) return false;
  if (
    Array.isArray(settings.scheduleDaysOfWeek) &&
    settings.scheduleDaysOfWeek.length > 0 &&
    !settings.scheduleDaysOfWeek.includes(cairoNow.weekday)
  ) {
    return false;
  }
  return true;
}

export function formatOverdueReminderMessage(
  template: string,
  vars: { studentName: string; balanceDue: number; centerName: string }
): string {
  return (template || DEFAULT_OVERDUE_REMINDER_TEMPLATE)
    .replace(/\{studentName\}/g, vars.studentName)
    .replace(/\{balanceDue\}/g, String(vars.balanceDue))
    .replace(/\{centerName\}/g, vars.centerName);
}

export async function runOverdueRemindersForTenant(params: {
  store: ILessonScoreStore;
  tenantId: string;
  centerName: string;
  settings: OverdueReminderSettings;
  todayYmd?: string;
}): Promise<{ processed: number; queued: number; skippedAlreadySent: number }> {
  const todayYmd = params.todayYmd ?? getCairoClockParts().ymd;
  const studentRows = await params.store.queryCollection<{
    id: string;
    tenantId: string;
    fullName: string;
    guardianPhone?: string;
    phone?: string;
    balanceDue?: number;
    isActive?: boolean;
  }>('center_students', [{ fieldPath: 'tenantId', op: 'EQUAL', value: params.tenantId }]);

  const overdue = studentRows
    .map((r) => r.data)
    .filter(
      (s) =>
        s.isActive !== false &&
        Number(s.balanceDue || 0) >= Math.max(1, params.settings.minBalanceDue || 1) &&
        Boolean(s.guardianPhone || s.phone)
    );

  let queued = 0;
  let skippedAlreadySent = 0;
  const nowIso = new Date().toISOString();

  for (const student of overdue) {
    const dedupePath = `overdue_reminder_runs/${params.tenantId}_${todayYmd}_${student.id}`;
    const existing = await params.store.getDocument(dedupePath).catch(() => null);
    if (existing?.exists) {
      skippedAlreadySent += 1;
      continue;
    }

    const messageText = formatOverdueReminderMessage(params.settings.messageTemplateAr, {
      studentName: student.fullName,
      balanceDue: Number(student.balanceDue || 0),
      centerName: params.centerName,
    });

    const logId = `notif-${randomUUID().slice(0, 10)}`;
    await params.store.commit([
      {
        type: 'set',
        documentPath: dedupePath,
        data: { tenantId: params.tenantId, studentId: student.id, date: todayYmd, createdAt: nowIso },
        currentDocument: { exists: false },
      },
      {
        type: 'set',
        documentPath: `notification_logs/${params.tenantId}~${logId}`,
        data: {
          id: logId,
          tenantId: params.tenantId,
          recipientPhone: student.guardianPhone || student.phone || '',
          recipientUserId: student.id,
          channel: 'whatsapp',
          templateName: 'overdue_payment_reminder_ar',
          payload: {
            studentName: student.fullName,
            balanceDue: Number(student.balanceDue || 0),
            messageText,
          },
          status: 'queued',
          retryCount: 0,
          scheduledAt: nowIso,
        },
      },
    ]);
    queued += 1;
  }

  return { processed: overdue.length, queued, skippedAlreadySent };
}

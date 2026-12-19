import { NextRequest, NextResponse } from 'next/server';
import { createServerFirestoreStore } from '@/lib/firebase/server';
import {
  getCairoClockParts,
  runOverdueRemindersForTenant,
  shouldRunReminderSchedule,
  type OverdueReminderSettings,
} from '@/lib/notifications/overdue-reminders';

export const dynamic = 'force-dynamic';

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const headerSecret = req.headers.get('x-cron-secret')?.trim();
  const authHeader = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  return headerSecret === secret || authHeader === secret;
}

export async function POST(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ message: 'Unauthorized cron trigger' }, { status: 401 });
  }

  const store = await createServerFirestoreStore({ callerIdToken: '', requireServiceAccount: true });
  const cairoNow = getCairoClockParts();

  const settingsDocs = await store.queryCollection<OverdueReminderSettings>(
    'center_reminder_settings',
    [{ fieldPath: 'enabled', op: 'EQUAL', value: true }]
  );

  const summary: Array<{ tenantId: string; queued: number; skippedAlreadySent: number }> = [];

  for (const doc of settingsDocs) {
    const settings = doc.data;
    if (!shouldRunReminderSchedule(settings, cairoNow)) continue;

    const tenantSnap = await store
      .getDocument<{ id: string; nameAr?: string; isActive?: boolean }>(`tenants/${settings.tenantId}`)
      .catch(() => null);
    if (!tenantSnap?.exists || tenantSnap.data?.isActive === false) continue;

    const res = await runOverdueRemindersForTenant({
      store,
      tenantId: settings.tenantId,
      centerName: tenantSnap.data?.nameAr || 'السنتر التعليمي',
      settings,
      todayYmd: cairoNow.ymd,
    });
    summary.push({ tenantId: settings.tenantId, queued: res.queued, skippedAlreadySent: res.skippedAlreadySent });
  }

  return NextResponse.json({
    ok: true,
    cairoNow,
    executedTenants: summary.length,
    summary,
  });
}

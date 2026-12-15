import { describe, expect, it, vi } from 'vitest';
import {
  defaultOverdueReminderSettings,
  formatOverdueReminderMessage,
  runOverdueRemindersForTenant,
  shouldRunReminderSchedule,
} from '@/lib/notifications/overdue-reminders';
import type { ILessonScoreStore } from '@/lib/firebase/server';

describe('Feature 3: Scheduled Overdue Payment Reminders (Cloudflare Cron)', () => {
  it('evaluates schedule hour and weekday in Cairo time and formats custom template', () => {
    const settings = {
      ...defaultOverdueReminderSettings('tenant-1'),
      enabled: true,
      scheduleHourCairo: 10,
      scheduleDaysOfWeek: [0, 3],
    };

    expect(shouldRunReminderSchedule(settings, { ymd: '2026-12-16', hour: 10, weekday: 3 })).toBe(true);
    expect(shouldRunReminderSchedule(settings, { ymd: '2026-12-16', hour: 11, weekday: 3 })).toBe(false);
    expect(shouldRunReminderSchedule(settings, { ymd: '2026-12-16', hour: 10, weekday: 2 })).toBe(false);

    const msg = formatOverdueReminderMessage(settings.messageTemplateAr, {
      studentName: 'سارة',
      balanceDue: 350,
      centerName: 'سنتر الماهر',
    });
    expect(msg).toContain('سارة');
    expect(msg).toContain('350');
    expect(msg).toContain('سنتر الماهر');
  });

  it('queues reminders only for overdue students and prevents duplicate runs on the same day', async () => {
    const docs = new Map<string, Record<string, unknown>>();
    const mockStore = {
      queryCollection: vi.fn(async () => [
        {
          id: 'std-1',
          data: { id: 'std-1', tenantId: 't1', fullName: 'طالب متأخر', guardianPhone: '01012345678', balanceDue: 200, isActive: true },
        },
        {
          id: 'std-2',
          data: { id: 'std-2', tenantId: 't1', fullName: 'طالب مسدد', guardianPhone: '01099999999', balanceDue: 0, isActive: true },
        },
      ]),
      getDocument: vi.fn(async (path: string) => {
        const d = docs.get(path);
        return d ? { exists: true, data: d } : { exists: false };
      }),
      commit: vi.fn(async (writes: Array<{ type: string; documentPath: string; data?: Record<string, unknown> }>) => {
        for (const w of writes) {
          if (w.type === 'set' && w.data) docs.set(w.documentPath, w.data);
        }
      }),
    } as unknown as ILessonScoreStore;

    const settings = { ...defaultOverdueReminderSettings('t1'), enabled: true, minBalanceDue: 50 };
    const firstRun = await runOverdueRemindersForTenant({
      store: mockStore,
      tenantId: 't1',
      centerName: 'سنتر الماهر',
      settings,
      todayYmd: '2026-12-16',
    });
    expect(firstRun.queued).toBe(1);
    expect(firstRun.skippedAlreadySent).toBe(0);

    // Same day re-run must skip already-reminded student
    const secondRun = await runOverdueRemindersForTenant({
      store: mockStore,
      tenantId: 't1',
      centerName: 'سنتر الماهر',
      settings,
      todayYmd: '2026-12-16',
    });
    expect(secondRun.queued).toBe(0);
    expect(secondRun.skippedAlreadySent).toBe(1);
  });
});

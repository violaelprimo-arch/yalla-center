'use client';

import React, { useEffect, useState } from 'react';
import { Clock, Save, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  defaultOverdueReminderSettings,
  type OverdueReminderSettings,
} from '@/lib/notifications/overdue-reminders';

const WEEKDAYS = [
  { id: 6, label: 'السبت' },
  { id: 0, label: 'الأحد' },
  { id: 1, label: 'الإثنين' },
  { id: 2, label: 'الثلاثاء' },
  { id: 3, label: 'الأربعاء' },
  { id: 4, label: 'الخميس' },
  { id: 5, label: 'الجمعة' },
];

export function OverdueReminderSettingsCard({
  tenantId,
  centerSlug,
  idToken,
}: {
  tenantId: string;
  centerSlug: string;
  idToken: string | null;
}) {
  const [settings, setSettings] = useState<OverdueReminderSettings>(() =>
    defaultOverdueReminderSettings(tenantId)
  );
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    if (!idToken) return;
    fetch(`/api/center/${centerSlug}/reminders/settings`, {
      headers: { Authorization: `Bearer ${idToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { settings?: OverdueReminderSettings } | null) => {
        if (data?.settings) setSettings(data.settings);
      })
      .catch(() => {});
  }, [centerSlug, idToken]);

  const toggleDay = (dayId: number) => {
    setSettings((prev) => {
      const exists = prev.scheduleDaysOfWeek.includes(dayId);
      const next = exists
        ? prev.scheduleDaysOfWeek.filter((d) => d !== dayId)
        : [...prev.scheduleDaysOfWeek, dayId];
      return { ...prev, scheduleDaysOfWeek: next };
    });
  };

  const handleSave = async () => {
    if (!idToken) return;
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch(`/api/center/${centerSlug}/reminders/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          enabled: settings.enabled,
          scheduleHourCairo: settings.scheduleHourCairo,
          scheduleDaysOfWeek: settings.scheduleDaysOfWeek,
          minBalanceDue: settings.minBalanceDue,
          messageTemplateAr: settings.messageTemplateAr,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      setStatus({ ok: res.ok, msg: data.message || (res.ok ? 'تم الحفظ بنجاح.' : 'تعذّر الحفظ.') });
    } catch {
      setStatus({ ok: false, msg: 'تعذّر الاتصال بالخادم.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 space-y-4 text-xs" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-brand-cyan-500" />
          <h3 className="text-sm font-black text-foreground">
            التذكير التلقائي بالمتأخرات (Cloudflare Cron)
          </h3>
        </div>
        <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
            className="rounded border-border text-brand-cyan-600"
          />
          <span>تفعيل الإرسال المجدول</span>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="space-y-1.5">
          <span className="font-bold">ساعة الإرسال (بتوقيت القاهرة)</span>
          <select
            value={settings.scheduleHourCairo}
            onChange={(e) => setSettings({ ...settings, scheduleHourCairo: Number(e.target.value) })}
            className="w-full h-9 px-3 rounded-xl border border-border bg-background font-bold"
          >
            {Array.from({ length: 24 }).map((_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1.5">
          <span className="font-bold">الحد الأدنى للمديونية (ج.م)</span>
          <input
            type="number"
            min={1}
            value={settings.minBalanceDue}
            onChange={(e) => setSettings({ ...settings, minBalanceDue: Number(e.target.value) || 1 })}
            className="w-full h-9 px-3 rounded-xl border border-border bg-background font-bold"
          />
        </label>
      </div>

      <div className="space-y-1.5">
        <span className="font-bold block">أيام الإرسال الأسبوعية</span>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((day) => {
            const active = settings.scheduleDaysOfWeek.includes(day.id);
            return (
              <button
                key={day.id}
                type="button"
                onClick={() => toggleDay(day.id)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                  active
                    ? 'bg-brand-cyan-600 text-white border-brand-cyan-600'
                    : 'bg-background text-muted-foreground border-border'
                }`}
              >
                {day.label}
              </button>
            );
          })}
        </div>
      </div>

      <label className="space-y-1.5 block">
        <span className="font-bold block">
          نص رسالة التذكير (المتغيرات المتاحة: {'{studentName}'} · {'{balanceDue}'} · {'{centerName}'})
        </span>
        <textarea
          rows={3}
          value={settings.messageTemplateAr}
          onChange={(e) => setSettings({ ...settings, messageTemplateAr: e.target.value })}
          className="w-full p-3 rounded-xl border border-border bg-background text-xs"
        />
      </label>

      {status && (
        <div
          className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
            status.ok
              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
          }`}
        >
          {status.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          <span>{status.msg}</span>
        </div>
      )}

      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          disabled={saving}
          onClick={() => void handleSave()}
          className="bg-brand-cyan-600 hover:bg-brand-cyan-700 text-white font-bold gap-1.5"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات التذكير'}</span>
        </Button>
      </div>
    </div>
  );
}

'use client';

import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { Database, Download, FileSpreadsheet, ShieldCheck, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { TenantBackupBundle } from '@/lib/firebase/backup-service';

export function CenterBackupCard({
  centerSlug,
  idToken,
}: {
  centerSlug: string;
  idToken: string | null;
}) {
  const [busy, setBusy] = useState<'json' | 'excel' | 'snapshot' | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const fetchBundle = async (): Promise<TenantBackupBundle> => {
    const res = await fetch(`/api/center/${centerSlug}/backup`, {
      headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(data.message || 'تعذّر تصدير بيانات السنتر.');
    }
    return (await res.json()) as TenantBackupBundle;
  };

  const handleDownloadJson = async () => {
    setBusy('json');
    setStatus(null);
    try {
      const bundle = await fetchBundle();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `yalla-center-${centerSlug}-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatus({ ok: true, msg: 'تم تصدير النسخة الكاملة بصيغة JSON بنجاح.' });
    } catch (err) {
      setStatus({ ok: false, msg: err instanceof Error ? err.message : 'تعذّر التصدير.' });
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadExcel = async () => {
    setBusy('excel');
    setStatus(null);
    try {
      const bundle = await fetchBundle();
      const wb = XLSX.utils.book_new();
      const sheets: Array<[string, keyof TenantBackupBundle['collections']]> = [
        ['الطلاب', 'center_students'],
        ['المعلمون', 'teacher_profiles'],
        ['المجموعات', 'center_groups'],
        ['الفروع', 'center_branches'],
        ['الفواتير', 'center_invoices'],
        ['المدفوعات', 'center_payments'],
        ['المصروفات', 'center_expenses'],
      ];
      for (const [sheetName, colKey] of sheets) {
        const rows = bundle.collections[colKey] || [];
        const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ 'ملاحظة': 'لا توجد بيانات' }]);
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
      }
      XLSX.writeFile(
        wb,
        `yalla-center-${centerSlug}-backup-${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      setStatus({ ok: true, msg: 'تم تصدير مصنف Excel الشامل للسنتر بنجاح.' });
    } catch (err) {
      setStatus({ ok: false, msg: err instanceof Error ? err.message : 'تعذّر تصدير Excel.' });
    } finally {
      setBusy(null);
    }
  };

  const handleCreateSnapshot = async () => {
    setBusy('snapshot');
    setStatus(null);
    try {
      const res = await fetch(`/api/center/${centerSlug}/backup`, {
        method: 'POST',
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; backupId?: string };
      if (!res.ok) throw new Error(data.message || 'تعذّر حفظ النسخة الاحتياطية.');
      setStatus({
        ok: true,
        msg: `${data.message || 'تم حفظ النسخة الاحتياطية السحابية.'} (${data.backupId || ''})`,
      });
    } catch (err) {
      setStatus({ ok: false, msg: err instanceof Error ? err.message : 'تعذّر النسخ الاحتياطي.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 space-y-4 text-xs" dir="rtl">
      <div className="flex items-center gap-2 border-b border-border pb-3">
        <Database className="w-4 h-4 text-brand-cyan-500" />
        <div>
          <h3 className="text-sm font-black text-foreground">
            تصدير بيانات السنتر الكاملة والنسخ الاحتياطي الدوري
          </h3>
          <p className="text-[11px] text-muted-foreground">
            تصدير جميع الجداول (الطلاب، المعلمين، المجموعات، الحسابات) بصيغة JSON أو Excel، وحفظ نسخة سحابية.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy !== null}
          onClick={() => void handleDownloadJson()}
          className="font-bold gap-1.5"
        >
          <Download className="w-3.5 h-3.5 text-brand-cyan-500" />
          <span>{busy === 'json' ? 'جارٍ التصدير...' : 'تصدير JSON كامل'}</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy !== null}
          onClick={() => void handleDownloadExcel()}
          className="font-bold gap-1.5"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
          <span>{busy === 'excel' ? 'جارٍ التصدير...' : 'تصدير Excel شامل'}</span>
        </Button>

        <Button
          type="button"
          size="sm"
          disabled={busy !== null}
          onClick={() => void handleCreateSnapshot()}
          className="bg-brand-cyan-600 hover:bg-brand-cyan-700 text-white font-bold gap-1.5"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{busy === 'snapshot' ? 'جارٍ النسخ...' : 'حفظ نسخة احتياطية سحابية الآن'}</span>
        </Button>
      </div>

      {status && (
        <div
          className={`p-3 rounded-xl font-bold flex items-center gap-2 ${
            status.ok
              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
          }`}
        >
          {status.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{status.msg}</span>
        </div>
      )}
    </div>
  );
}

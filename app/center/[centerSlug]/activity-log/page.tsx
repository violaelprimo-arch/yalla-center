'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  ShieldCheck,
  Search,
  RefreshCw,
  Calendar,
  UserCheck,
  Filter,
  AlertCircle,
  Clock,
} from 'lucide-react';
import { useTenant } from '@/components/layout/tenant-provider';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { authorizedFetch } from '@/lib/firebase/client';
import type { AuditLogEntry } from '@/lib/firebase/audit-service';

const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  OWNER_CENTER_ACCESS: { label: 'دخول مالك المنصة', color: 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30' },
  INVOICE_CREATE: { label: 'إنشاء فاتورة / إيصال', color: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/30' },
  PAYMENT_COLLECT: { label: 'تحصيل دفعة مالية', color: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' },
  DISCOUNT_APPLY: { label: 'تطبيق خصم مالي', color: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30' },
  EXPENSE_CREATE: { label: 'تسجيل مصروف', color: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30' },
  SHIFT_CLOSE: { label: 'تقفيل / حفظ وردية', color: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30' },
  TEACHER_ADVANCE: { label: 'صرف سلفة معلم', color: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30' },
  PAYROLL_UPDATE: { label: 'تحديث رواتب المعلمين', color: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30' },
  STUDENT_CREATE: { label: 'إضافة طالب', color: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' },
  STUDENT_UPDATE: { label: 'تعديل بيانات طالب', color: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30' },
  STUDENT_DELETE: { label: 'حذف طالب', color: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30' },
  TEACHER_CREATE: { label: 'إضافة معلم', color: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' },
  TEACHER_UPDATE: { label: 'تعديل معلم / صلاحيات', color: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30' },
  TEACHER_ARCHIVE: { label: 'أرشفة معلم', color: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30' },
  PERMISSIONS_UPDATE: { label: 'تغيير الصلاحيات', color: 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30' },
  CREDENTIALS_UPDATE: { label: 'تحديث بيانات الدخول', color: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30' },
};

export default function CenterActivityLogPage() {
  const { tenant, currentRole, masterData } = useTenant();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('all');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (actorFilter.trim()) params.set('actor', actorFilter.trim());
      if (actionFilter !== 'all') params.set('action', actionFilter);

      const res = await authorizedFetch(
        `/api/center/${encodeURIComponent(tenant.slug)}/audit-logs?${params.toString()}`,
        { cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'تعذّر تحميل سجل النشاط');
      }
      setLogs(Array.isArray(data.data) ? data.data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل سجل النشاط');
    } finally {
      setLoading(false);
    }
  }, [tenant.slug, fromDate, toDate, actorFilter, actionFilter]);

  useEffect(() => {
    if (!masterData.auth.loading) {
      void loadLogs();
    }
  }, [loadLogs, masterData.auth.loading]);

  if (!['PLATFORM_OWNER', 'CENTER_ADMIN'].includes(currentRole)) {
    return (
      <div className="p-8 text-center text-muted-foreground" dir="rtl">
        سجل النشاط والمراجعة متاح لمدير السنتر ومالك المنصة فقط.
      </div>
    );
  }

  return (
    <div className="space-y-6" dir="rtl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="text-2xl font-black text-foreground flex items-center gap-2">
            <ShieldCheck className="w-7 h-7 text-brand-cyan-500" />
            <span>سجل النشاط والمراجعة — {tenant.nameAr}</span>
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            سجل غير قابل للتعديل أو الحذف (Append-Only) يوثّق العمليات المالية، تعديلات الطلاب والمعلمين، الصلاحيات، ودخول مالك المنصة.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={loadLogs}
          disabled={loading}
          className="gap-1.5 text-xs font-bold self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث السجل</span>
        </Button>
      </div>

      {/* Filters Bar */}
      <div className="card-elevated p-4 rounded-2xl border border-border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="text-xs space-y-1">
          <span className="font-bold text-muted-foreground flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" /> من تاريخ
          </span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full h-9 px-3 rounded-xl border border-border bg-background text-xs"
          />
        </label>

        <label className="text-xs space-y-1">
          <span className="font-bold text-muted-foreground flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" /> إلى تاريخ
          </span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full h-9 px-3 rounded-xl border border-border bg-background text-xs"
          />
        </label>

        <label className="text-xs space-y-1">
          <span className="font-bold text-muted-foreground flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5" /> المستخدم / الدور
          </span>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              placeholder="بحث بالاسم أو UID أو الدور..."
              className="w-full h-9 pr-8 pl-3 rounded-xl border border-border bg-background text-xs"
            />
          </div>
        </label>

        <label className="text-xs space-y-1">
          <span className="font-bold text-muted-foreground flex items-center gap-1">
            <Filter className="w-3.5 h-3.5" /> نوع العملية
          </span>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="w-full h-9 px-3 rounded-xl border border-border bg-background text-xs font-semibold"
          >
            <option value="all">جميع العمليات</option>
            {Object.entries(ACTION_LABELS).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Logs List */}
      <div className="space-y-3">
        {loading ? (
          <div className="card-elevated p-8 rounded-2xl border border-border text-center text-xs text-muted-foreground">
            جاري تحميل سجل النشاط السحابي...
          </div>
        ) : logs.length === 0 ? (
          <div className="card-elevated p-10 rounded-2xl border border-border text-center space-y-2">
            <Clock className="w-8 h-8 text-muted-foreground mx-auto opacity-60" />
            <p className="text-sm font-bold text-foreground">لا توجد سجلات مطابقة للفلتر الحالي</p>
            <p className="text-xs text-muted-foreground">
              تُسجَّل جميع العمليات المالية والإدارية ودخول مالك المنصة تلقائياً هنا.
            </p>
          </div>
        ) : (
          logs.map((log) => {
            const meta = ACTION_LABELS[log.action] || {
              label: log.action,
              color: 'bg-muted text-foreground border-border',
            };
            return (
              <div
                key={log.id}
                className="card-elevated p-4 rounded-2xl border border-border flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${meta.color}`}>
                      {meta.label}
                    </span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {log.targetType}: {log.targetId}
                    </Badge>
                  </div>
                  <span className="text-[11px] font-mono text-muted-foreground" dir="ltr">
                    {log.timestamp ? new Date(log.timestamp).toLocaleString('ar-EG') : '—'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span>
                    <strong className="text-foreground">المنفّذ:</strong> {log.actorName || log.actorUid}
                  </span>
                  <Badge variant="cyan" className="text-[10px]">
                    {log.actorRole}
                  </Badge>
                  <span className="text-[10px] font-mono truncate max-w-xs" title={log.userAgent}>
                    UA: {log.userAgent}
                  </span>
                </div>

                {(log.before || log.after) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-border/60 text-[11px] font-mono">
                    {log.before && (
                      <div className="p-2 rounded-lg bg-rose-500/5 border border-rose-500/20 text-foreground overflow-x-auto" dir="ltr">
                        <span className="text-rose-500 font-bold block mb-0.5">Before:</span>
                        {JSON.stringify(log.before)}
                      </div>
                    )}
                    {log.after && (
                      <div className="p-2 rounded-lg bg-emerald-500/5 border border-emerald-500/20 text-foreground overflow-x-auto" dir="ltr">
                        <span className="text-emerald-500 font-bold block mb-0.5">After:</span>
                        {JSON.stringify(log.after)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

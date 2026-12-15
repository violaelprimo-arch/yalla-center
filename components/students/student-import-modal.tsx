'use client';

import React, { useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { EducationalStage } from '@/lib/students/excel-import';
import type { User } from '@/lib/dal/types';
import {
  downloadStudentsImportTemplate,
  parseStudentsSpreadsheetFile,
  type StudentImportPreview,
} from '@/lib/students/excel-import';

interface StudentImportModalProps {
  centerSlug: string;
  idToken: string | null;
  stages: EducationalStage[];
  existingStudents: User[];
  onClose: () => void;
  onSuccess: () => void;
}

export function StudentImportModal({
  centerSlug,
  idToken,
  stages,
  existingStudents,
  onClose,
  onSuccess,
}: StudentImportModalProps) {
  const [fileName, setFileName] = useState<string>('');
  const [preview, setPreview] = useState<StudentImportPreview | null>(null);
  const [parsing, setParsing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setFileName(file.name);
    setParsing(true);
    try {
      const parsed = await parseStudentsSpreadsheetFile(file, {
        stages,
        existingStudents,
      });
      setPreview(parsed);
      if (parsed.rows.length === 0) {
        setErrorMsg('الملف فارغ أو لا يحتوي على صفوف بيانات صالحة.');
      }
    } catch {
      setErrorMsg('تعذّر قراءة الملف. تأكد من أنه ملف Excel (.xlsx/.xls) أو CSV صالح.');
      setPreview(null);
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!preview || preview.validCount === 0 || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const validRows = preview.rows
        .filter((r) => r.status === 'valid')
        .map((r) => ({
          fullName: r.fullName,
          phone: r.phone,
          guardianPhone: r.guardianPhone,
          resolvedStageId: r.resolvedStageId,
          resolvedGradeId: r.resolvedGradeId,
          studentCode: r.studentCode,
          schoolName: r.schoolName,
          email: r.email,
        }));

      const res = await fetch(`/api/center/${centerSlug}/students/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({ rows: validRows }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || 'تعذّر حفظ الطلاب في قاعدة البيانات.');
        return;
      }
      setSuccessMsg(data.message || `تم استيراد ${validRows.length} طالب بنجاح.`);
      onSuccess();
    } catch {
      setErrorMsg('تعذّر الاتصال بالخادم أثناء الاستيراد.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
      <div className="bg-card border border-border rounded-3xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="p-5 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-foreground">
                استيراد الطلاب من Excel / CSV
              </h2>
              <p className="text-xs text-muted-foreground">
                ارفع ملف الطلاب لمعاينة البيانات والتحقق من الأخطاء والتكرار قبل الحفظ السحابي.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة الاستيراد"
            className="p-2 rounded-xl hover:bg-muted text-muted-foreground"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl border border-dashed border-border bg-muted/20">
            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-bold text-foreground">
              <span className="px-4 py-2 rounded-xl bg-brand-cyan-600 hover:bg-brand-cyan-700 text-white inline-flex items-center gap-2">
                <Upload className="w-4 h-4" />
                <span>{parsing ? 'جارٍ القراءة...' : 'اختيار ملف Excel أو CSV'}</span>
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="sr-only"
              />
              {fileName && <span className="text-muted-foreground font-mono">{fileName}</span>}
            </label>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={downloadStudentsImportTemplate}
              className="text-xs font-bold gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تحميل نموذج Excel جاهز</span>
            </Button>
          </div>

          {errorMsg && (
            <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {preview && preview.rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="outline">الإجمالي: {preview.rows.length}</Badge>
                <Badge variant="success">صالح للحفظ: {preview.validCount}</Badge>
                <Badge variant="destructive">أخطاء: {preview.errorCount}</Badge>
                <Badge variant="warning">مكرر: {preview.duplicateCount}</Badge>
              </div>

              <div className="border border-border rounded-2xl overflow-x-auto max-h-72">
                <table className="w-full text-xs text-right">
                  <thead className="bg-muted/50 border-b border-border sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3 font-bold">#</th>
                      <th className="py-2.5 px-3 font-bold">الاسم</th>
                      <th className="py-2.5 px-3 font-bold">هاتف الطالب</th>
                      <th className="py-2.5 px-3 font-bold">ولي الأمر</th>
                      <th className="py-2.5 px-3 font-bold">المرحلة / الصف</th>
                      <th className="py-2.5 px-3 font-bold">الحالة والملاحظات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {preview.rows.map((row) => (
                      <tr
                        key={row.rowNumber}
                        className={
                          row.status === 'valid'
                            ? 'bg-card'
                            : row.status === 'duplicate'
                              ? 'bg-amber-500/5'
                              : 'bg-rose-500/5'
                        }
                      >
                        <td className="py-2 px-3 font-mono text-muted-foreground">{row.rowNumber}</td>
                        <td className="py-2 px-3 font-bold">{row.fullName || '—'}</td>
                        <td className="py-2 px-3 font-mono" dir="ltr">{row.phone || '—'}</td>
                        <td className="py-2 px-3 font-mono" dir="ltr">{row.guardianPhone || '—'}</td>
                        <td className="py-2 px-3">
                          {[row.stageInput, row.gradeInput].filter(Boolean).join(' / ') || '—'}
                        </td>
                        <td className="py-2 px-3">
                          {row.status === 'valid' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                              ✓ جاهز للاستيراد
                            </span>
                          ) : (
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">
                              {row.errors.join(' · ')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-border bg-muted/20 flex items-center justify-end gap-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            إغلاق
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!preview || preview.validCount === 0 || submitting}
            onClick={() => void handleConfirmImport()}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {submitting
                ? 'جارٍ الحفظ...'
                : `استيراد الصفوف الصالحة (${preview?.validCount ?? 0})`}
            </span>
          </Button>
        </div>
      </div>
    </div>
  );
}

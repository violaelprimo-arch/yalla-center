'use client';

import React, { useState } from 'react';
import { X, Key, CheckCircle2, AlertTriangle, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getVideoAuthHeaders } from '@/lib/videos/client';
import type { EducationalVideo, VideoStudentEntitlement } from '@/lib/videos/types';

export interface CodeRedeemModalProps {
  isOpen: boolean;
  onClose: () => void;
  centerSlug: string;
  studentName?: string;
  onSuccess: (entitlement: VideoStudentEntitlement, video: EducationalVideo) => void;
}

export function CodeRedeemModal({
  isOpen,
  onClose,
  centerSlug,
  studentName,
  onSuccess,
}: CodeRedeemModalProps) {
  const [code, setCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError('يرجى إدخال كود التفعيل');
      return;
    }

    try {
      setIsSubmitting(true);
      setError('');
      const headers = await getVideoAuthHeaders(undefined, true);
      const res = await fetch(`/api/center/${centerSlug}/videos/redeem`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          code: code.trim(),
          studentName,
        }),
      });

      const data = await res.json();
      if (data.success) {
        onSuccess(data.entitlement, data.video);
        onClose();
        setCode('');
      } else {
        setError(data.error || 'فشل تفعيل الكود');
      }
    } catch {
      setError('تعذّر الاتصال بخدمة التفعيل السحابية');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm overflow-y-auto" dir="rtl">
      <div className="relative w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-border bg-muted/40">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-500 flex items-center justify-center">
              <Key className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">تفعيل درس تعليمي</h2>
              <p className="text-xs text-muted-foreground">أدخل الكود الممنوح لك من مدرس المادة</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-semibold text-foreground block">
              كود المشاهدة (Activation Code) <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="VID-XXXX-XXXX"
              className="w-full px-4 py-3 rounded-xl bg-background border border-border text-center text-lg font-mono font-black tracking-widest text-cyan-500 focus:outline-none focus:border-cyan-500"
            />
            <p className="text-[11px] text-muted-foreground text-center">
              مثال: VID-K7X9-M2W4 (الكود غير حساس للمسافات)
            </p>
          </div>

          <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-xs text-cyan-600 dark:text-cyan-400 space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>حماية وتوثيق المشاهدة:</span>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              بمجرد تفعيل الكود يتم ربط الدرس بحسابك الشخصي وتمنح عدد الجلسات المصرحة لك دون إمكانية استخدامه من قِبل طالب آخر.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              إلغاء
            </Button>
            <Button type="submit" variant="cyan" disabled={isSubmitting || !code.trim()} className="gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? 'جارٍ التحقق والتفعيل...' : 'تفعيل ومشاهدة الدرس'}</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

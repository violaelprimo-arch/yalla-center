'use client';

import React, { useEffect } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    fetch('/api/observability/error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: error?.name || 'Error',
        message: error?.message || 'Unhandled client error',
        stack: error?.stack,
        route: typeof window !== 'undefined' ? window.location.pathname : undefined,
      }),
    }).catch(() => {});
  }, [error]);

  return (
    <html lang="ar" dir="rtl">
      <body className="min-h-screen bg-[#070B19] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-slate-800 bg-[#0B132B] p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-400 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-black">حدث خطأ غير متوقع</h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            تم تسجيل تفاصيل الخطأ التقنية دون أي بيانات شخصية. يمكنك إعادة المحاولة الآن.
          </p>
          <Button
            type="button"
            onClick={() => reset()}
            className="bg-cyan-600 hover:bg-cyan-500 text-white font-bold gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>إعادة المحاولة</span>
          </Button>
        </div>
      </body>
    </html>
  );
}

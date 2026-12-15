'use client';

import React, { useEffect, useState } from 'react';
import { ShieldCheck, KeyRound, CheckCircle2, AlertTriangle } from 'lucide-react';
import { BrandLogo } from '@/components/brand/brand-logo';
import { Button } from '@/components/ui/button';

export default function TwoFactorChallengePage() {
  const [loading, setLoading] = useState(true);
  const [enrolled, setEnrolled] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [manualSecret, setManualSecret] = useState('');
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth/2fa/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then(async (status: { enrolled?: boolean; verified?: boolean } | null) => {
        if (!status) {
          window.location.href = '/login';
          return;
        }
        if (status.verified) {
          const next = new URLSearchParams(window.location.search).get('next') || '/';
          window.location.href = next.startsWith('/') ? next : '/';
          return;
        }
        setEnrolled(Boolean(status.enrolled));
        if (!status.enrolled) {
          const setupRes = await fetch('/api/auth/2fa/setup', { method: 'POST' });
          if (setupRes.ok) {
            const setup = (await setupRes.json()) as { qrDataUrl?: string; secret?: string };
            setQrDataUrl(setup.qrDataUrl || '');
            setManualSecret(setup.secret || '');
          }
        }
      })
      .catch(() => {
        setError('تعذّر تحميل حالة التحقق بخطوتين.');
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/2fa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        setError(data.message || 'رمز التحقق غير صحيح.');
        return;
      }
      const next = new URLSearchParams(window.location.search).get('next') || '/';
      window.location.href = next.startsWith('/') ? next : '/';
    } catch {
      setError('تعذّر الاتصال بالخادم.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4" dir="rtl">
      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-xl space-y-5">
        <div className="flex items-center justify-between">
          <BrandLogo theme="dark" width={120} height={30} />
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-cyan-500/10 text-brand-cyan-600 dark:text-brand-cyan-400 text-xs font-bold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>2FA إجباري</span>
          </span>
        </div>

        <div className="space-y-1">
          <h1 className="text-lg font-black text-foreground">
            {enrolled ? 'التحقق بخطوتين (TOTP)' : 'تفعيل المصادقة الثنائية الإلزامية'}
          </h1>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {enrolled
              ? 'أدخل الرمز المكون من 6 أرقام من تطبيق المصادقة (Google Authenticator أو Authy) للمتابعة.'
              : 'حسابك يتطلب تفعيل المصادقة الثنائية. امسح رمز QR بتطبيق المصادقة ثم أدخل الرمز المكون من 6 أرقام.'}
          </p>
        </div>

        {loading ? (
          <p className="text-xs text-muted-foreground py-6 text-center">جارٍ التحقق من الجلسة...</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {!enrolled && qrDataUrl && (
              <div className="p-4 rounded-2xl border border-border bg-white flex flex-col items-center gap-2">
                <img src={qrDataUrl} alt="TOTP QR Code" width={180} height={180} />
                {manualSecret && (
                  <p className="text-[11px] font-mono text-slate-700 break-all text-center" dir="ltr">
                    {manualSecret}
                  </p>
                )}
              </div>
            )}

            {error && (
              <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-brand-cyan-500" />
                <span>رمز التحقق (6 أرقام)</span>
              </span>
              <input
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                dir="ltr"
                placeholder="000000"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="w-full h-11 px-4 rounded-xl border border-border bg-background text-center font-mono text-lg tracking-[0.4em] font-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-cyan-500"
              />
            </label>

            <Button
              type="submit"
              disabled={submitting || code.length !== 6}
              className="w-full h-11 bg-brand-cyan-600 hover:bg-brand-cyan-700 text-white font-bold gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'جارٍ التحقق...' : 'تأكيد ودخول'}</span>
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

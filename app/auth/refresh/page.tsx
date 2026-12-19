'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { BrandLogo } from '@/components/brand/brand-logo';
import {
  ensureFirebasePersistence,
  getFirebaseClientServices,
  syncServerAuthSession,
} from '@/lib/firebase/client';

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
  if (trimmed.startsWith('/auth/refresh') || trimmed.startsWith('/login')) return '/';
  return trimmed;
}

function RefreshSessionInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get('next'));
  const [statusMessage, setStatusMessage] = useState('جاري استعادة جلستك الآمنة...');

  useEffect(() => {
    let active = true;

    async function refreshSession() {
      const services = getFirebaseClientServices();
      if (!services) {
        if (active) router.replace(`/login?redirect=${encodeURIComponent(nextPath)}`);
        return;
      }

      try {
        await ensureFirebasePersistence(services.auth);
        if (typeof services.auth.authStateReady === 'function') {
          await services.auth.authStateReady();
        }
        const currentUser = services.auth.currentUser;
        if (!currentUser) {
          if (active) router.replace(`/login?redirect=${encodeURIComponent(nextPath)}`);
          return;
        }

        const freshToken = await currentUser.getIdToken(true);
        const synced = await syncServerAuthSession(freshToken);
        if (!synced.ok) {
          if (active) router.replace(`/login?redirect=${encodeURIComponent(nextPath)}`);
          return;
        }

        if (active) {
          setStatusMessage('تم تجديد الجلسة بنجاح، جارٍ الدخول...');
          router.replace(nextPath);
        }
      } catch {
        if (active) router.replace(`/login?redirect=${encodeURIComponent(nextPath)}`);
      }
    }

    refreshSession();
    return () => {
      active = false;
    };
  }, [nextPath, router]);

  return (
    <div dir="rtl" className="min-h-screen flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-8 text-center shadow-soft-md space-y-5">
        <div className="flex justify-center">
          <BrandLogo width={160} height={40} priority />
        </div>
        <div className="flex justify-center">
          <span className="h-9 w-9 rounded-full border-4 border-brand-cyan-500/25 border-t-brand-cyan-600 animate-spin" />
        </div>
        <p className="text-sm font-bold text-foreground">{statusMessage}</p>
        <p className="text-xs text-muted-foreground">لن تحتاج لإعادة إدخال بيانات الدخول ما دامت الجلسة نشطة.</p>
      </div>
    </div>
  );
}

export default function AuthRefreshPage() {
  return (
    <Suspense
      fallback={
        <div dir="rtl" className="min-h-screen flex items-center justify-center bg-background">
          <span className="h-8 w-8 rounded-full border-4 border-brand-cyan-500/25 border-t-brand-cyan-600 animate-spin" />
        </div>
      }
    >
      <RefreshSessionInner />
    </Suspense>
  );
}

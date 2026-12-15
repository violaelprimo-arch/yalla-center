'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ShieldCheck,
  Building2,
  Mail,
  Lock,
  ArrowRight,
  LogIn,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Users,
  GraduationCap,
  Briefcase,
  UserCheck,
  Eye,
  EyeOff,
  KeyRound,
  HelpCircle,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/brand/brand-logo';
import { Button } from '@/components/ui/button';
import { AcademicAchievementIllustration } from '@/components/motion/educational-graphics';
import {
  applyAuthenticatedClientSession,
  getFirebaseClientServices,
  performFullSignOut,
  signInFirebaseGoogle,
  signInFirebaseStaff,
  useFirebaseAuthSession,
} from '@/lib/firebase/client';
import { getArabicAuthErrorMessage } from '@/lib/firebase/errors';
import { resolveSafeRedirectUrl } from '@/lib/auth/portal-routing';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const reasonParam = searchParams.get('reason');

  const authSession = useFirebaseAuthSession();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [sharedDevice, setSharedDevice] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<{
    displayName: string;
    role: string;
    destination: string;
  } | null>(null);
  const [switchingAccount, setSwitchingAccount] = useState(false);

  // Detect already-authenticated active session
  useEffect(() => {
    if (authSession.loading) return;
    if (!authSession.user && !authSession.idToken) {
      setActiveSession(null);
      return;
    }

    let active = true;
    const headers: Record<string, string> = {};
    if (authSession.idToken) {
      headers.Authorization = `Bearer ${authSession.idToken}`;
    }

    fetch('/api/auth/me', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.authenticated && data?.user) {
          const destination = resolveSafeRedirectUrl(
            redirectParam,
            data.user.role,
            data.tenant?.slug,
            data.defaultRedirectUrl
          );
          setActiveSession({
            displayName: data.user.displayName || data.user.email || 'المستخدم الحالي',
            role: data.user.role,
            destination,
          });
        } else {
          setActiveSession(null);
        }
      })
      .catch(() => {
        if (active) setActiveSession(null);
      });

    return () => {
      active = false;
    };
  }, [authSession.loading, authSession.user, authSession.idToken, redirectParam]);

  // Password Reset Modal State
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  const handleSwitchAccount = async () => {
    setSwitchingAccount(true);
    setErrorMsg(null);
    try {
      await performFullSignOut({ redirectTo: false });
      setActiveSession(null);
    } finally {
      setSwitchingAccount(false);
    }
  };

  const handleAuthenticatedUser = async (idToken: string) => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, sharedDevice }),
      });
      const data = await res.json();
      if (res.ok && data.authenticated && data.user && data.defaultRedirectUrl) {
        const services = getFirebaseClientServices();
        applyAuthenticatedClientSession(
          data.idToken || idToken,
          services?.auth.currentUser ?? null
        );
        const destination = resolveSafeRedirectUrl(
          redirectParam,
          data.user.role,
          data.tenant?.slug,
          data.defaultRedirectUrl
        );
        setSuccessMsg(`مرحبًا بك، ${data.user.displayName}. جارٍ تحويلك إلى بوابتك...`);
        router.replace(destination);
      } else {
        setErrorMsg(data?.error || 'تعذّر التحقق من الصلاحيات السحابية للحساب.');
        setGoogleBusy(false);
      }
    } catch {
      setErrorMsg('تعذّر الاتصال بخادم التحقق من الصلاحيات.');
      setGoogleBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setErrorMsg('يرجى إدخال اسم المستخدم أو البريد الإلكتروني وكلمة المرور');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      if (authSession.user || authSession.idToken || activeSession) {
        await performFullSignOut({ redirectTo: false });
        setActiveSession(null);
      }

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          sharedDevice,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.authenticated) {
        const errorText = data.error || 'اسم المستخدم أو كلمة المرور غير صحيحة';
        setErrorMsg(getArabicAuthErrorMessage(errorText));
        setBusy(false);
        return;
      }

      // Successful server-side authentication
      if (data.user && data.defaultRedirectUrl) {
        if (data.idToken && typeof window !== 'undefined') {
          if (data.user.email && password) {
            const services = getFirebaseClientServices();
            if (services) {
              await signInFirebaseStaff(data.user.email, password, { sharedDevice }).catch((clientErr) => {
                console.warn('Client Firebase persistence sync skipped:', clientErr instanceof Error ? clientErr.message : 'unknown');
              });
            }
          }
          applyAuthenticatedClientSession(
            data.idToken,
            getFirebaseClientServices()?.auth.currentUser ?? null
          );
        }
        setSuccessMsg(`مرحبًا بك، ${data.user.displayName}. جارٍ تحويلك إلى بوابتك المعتمدة...`);
        const destination = resolveSafeRedirectUrl(
          redirectParam,
          data.user.role,
          data.tenant?.slug,
          data.defaultRedirectUrl
        );
        router.replace(destination);
      }
    } catch {
      setErrorMsg('تعذّر الاتصال بخدمة تسجيل الدخول. يرجى التحقق من اتصال الإنترنت.');
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleBusy(true);
    setErrorMsg(null);
    try {
      if (authSession.user || authSession.idToken || activeSession) {
        await performFullSignOut({ redirectTo: false });
        setActiveSession(null);
      }
      await signInFirebaseGoogle({ sharedDevice });
      const services = getFirebaseClientServices();
      const currentUser = services?.auth.currentUser;
      if (currentUser) {
        const idToken = await currentUser.getIdToken();
        await handleAuthenticatedUser(idToken);
      }
    } catch (err: unknown) {
      const msg = getArabicAuthErrorMessage(err, 'تعذّر إتمام تسجيل الدخول بحساب Google');
      setErrorMsg(msg);
      setGoogleBusy(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetIdentifier.trim()) {
      setResetError('يرجى إدخال اسم المستخدم أو البريد الإلكتروني');
      return;
    }

    setResetBusy(true);
    setResetMsg(null);
    setResetError(null);

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: resetIdentifier.trim() }),
      });
      const data = await res.json();
      setResetMsg(
        data.message ||
          'إذا كان هذا الحساب مسجلاً لدينا، فستصلك تعليمات استعادة كلمة المرور عبر البريد الإلكتروني.'
      );
    } catch {
      setResetError('تعذّر إرسال طلب الاستعادة. حاول مجددًا لاحقًا.');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-background text-foreground flex flex-col justify-between p-4 sm:p-8 relative overflow-hidden"
      dir="rtl"
    >
      {/* Ambient background glows */}
      <div className="absolute top-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-brand-cyan-500/10 blur-[130px] pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-10%] w-[500px] h-[500px] rounded-full bg-brand-blue-700/15 blur-[130px] pointer-events-none" />

      {/* Header */}
      <header className="w-full max-w-5xl mx-auto flex items-center justify-between z-10 py-2">
        <Link href="/" className="inline-block transition-transform hover:scale-[1.01]">
          <BrandLogo width={160} height={40} priority />
        </Link>
        <Link
          href="/"
          className="text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1.5 transition-colors"
        >
          <span>الرئيسية</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </header>

      {/* Main Login Container */}
      <main className="w-full max-w-4xl mx-auto my-auto py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center z-10">
        {/* Left Side: Login Form */}
        <div className="lg:col-span-7 bg-card border border-border rounded-2xl shadow-soft-lg p-6 sm:p-8 space-y-6">
          <div className="space-y-1">
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-brand-cyan-500/10 text-brand-cyan-600 dark:text-brand-cyan-400 border border-brand-cyan-500/20 inline-flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" />
              بوابة الدخول السحابية الموحدة
            </span>
            <h1 className="text-2xl font-black text-foreground pt-2">تسجيل الدخول إلى يلا سنتر</h1>
            <p className="text-xs text-muted-foreground">
              سجّل الدخول بحسابك السحابي للوصول التلقائي إلى بوابتك وصلاحياتك المعتمدة.
            </p>
          </div>

          {/* Active session banner */}
          {activeSession && (
            <div className="p-4 rounded-xl bg-brand-cyan-500/10 border border-brand-cyan-500/30 space-y-3">
              <div className="text-xs text-foreground">
                <p className="font-bold">أنت مسجل الدخول حالياً باسم: {activeSession.displayName}</p>
                <p className="text-muted-foreground mt-0.5">
                  يمكنك الانتقال مباشرة إلى بوابتك أو تسجيل الخروج لتبديل الحساب.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => router.replace(activeSession.destination)}
                  className="bg-brand-cyan-600 hover:bg-brand-cyan-500 text-white text-xs font-bold"
                >
                  الانتقال إلى بوابتك
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleSwitchAccount}
                  disabled={switchingAccount}
                  className="text-xs font-semibold"
                >
                  {switchingAccount ? 'جارٍ تسجيل الخروج…' : 'تسجيل الخروج وتبديل الحساب'}
                </Button>
              </div>
            </div>
          )}

          {/* Idle timeout notice for shared devices */}
          {reasonParam === 'idle' && !errorMsg && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>تم تسجيل الخروج تلقائياً بسبب الخمول على الجهاز المشترك حفاظاً على أمان البيانات.</span>
            </div>
          )}

          {/* Feedback messages */}
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Google Sign In */}
          <Button
            type="button"
            variant="outline"
            className="w-full flex items-center justify-center gap-3 py-2.5 rounded-xl border-border bg-background hover:bg-muted font-bold text-xs"
            onClick={handleGoogleSignIn}
            disabled={googleBusy || busy}
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span>{googleBusy ? 'جارٍ الاتصال بـ Google…' : 'تسجيل الدخول بحساب Google'}</span>
          </Button>

          <div className="relative flex items-center justify-center">
            <div className="border-t border-border w-full" />
            <span className="bg-card px-3 text-[11px] text-muted-foreground uppercase absolute">
              أو عبر اسم المستخدم أو البريد
            </span>
          </div>

          {/* Unified Username/Email & Password Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-muted-foreground" />
                <span>اسم المستخدم أو البريد الإلكتروني</span>
              </label>
              <input
                type="text"
                dir="ltr"
                required
                autoComplete="username"
                placeholder="username أو user@example.com"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-brand-cyan-500 transition-all text-left"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>كلمة المرور</span>
                </label>
                <button
                  type="button"
                  onClick={() => setIsResetOpen(true)}
                  className="text-[11px] font-bold text-brand-cyan-600 hover:text-brand-cyan-500 hover:underline"
                >
                  نسيت كلمة المرور؟
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 pl-10 rounded-xl border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-brand-cyan-500 transition-all text-left"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 transition-colors"
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Shared Device Option (Session-only & Idle Auto-Logout) */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-border bg-muted/30 hover:bg-muted/50 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={sharedDevice}
                onChange={(e) => setSharedDevice(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border text-brand-cyan-600 focus:ring-brand-cyan-500"
              />
              <span className="text-xs leading-relaxed">
                <strong className="text-foreground block">جهاز مشترك (مخصص للاستقبال والأجهزة العامة)</strong>
                <span className="text-[11px] text-muted-foreground">
                  جلسة مؤقتة تنتهي بإغلاق المتصفح مع خروج تلقائي بعد 15 دقيقة من عدم النشاط ومسح الكاش.
                </span>
              </span>
            </label>

            <Button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-brand-cyan-600 hover:bg-brand-cyan-500 text-white font-bold text-sm shadow-soft-sm flex items-center justify-center gap-2"
              disabled={busy || googleBusy}
            >
              <LogIn className="w-4 h-4" />
              <span>{busy ? 'جارٍ التحقق من الحساب…' : 'تسجيل الدخول'}</span>
            </Button>
          </form>

          {/* Security status */}
          <div className="pt-2 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>نظام أمان SaaS عالي التشفير</span>
            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              حماية مشفرة آمنة
            </span>
          </div>
        </div>

        {/* Right Side: Platform Architecture & Security Assurance */}
        <div className="lg:col-span-5 space-y-4">
          <div className="card-elevated p-6 rounded-2xl border border-border space-y-4 bg-muted/30">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-brand-cyan-600 dark:text-brand-cyan-400" />
                <span>منظومة الدخول السحابية الموثقة</span>
              </h2>
              <AcademicAchievementIllustration size="sm" />
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              يتم التحقق من الهوية والصلاحيات مركزياً عبر بنية مصادقة آمنة. يتم توجيه كل مستخدم آلياً إلى بوابته المعتمدة فور التحقق:
            </p>
            <div className="p-4 rounded-xl bg-card border border-border text-xs space-y-2.5">
              <div className="flex items-center gap-2 text-muted-foreground">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>عزل كامل بين بيانات المراكز والسناتر التعليمية</span>
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>دعم اسم المستخدم الموحد أو البريد الرسمي أو حساب Google</span>
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>توجيه تلقائي للأدوار (المالك، الإدارة، المعلمون، الاستقبال، الطلاب)</span>
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>حماية متقدمة ضد هجمات التخمين ومحاولات الدخول المتكررة</span>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Password Reset Modal */}
      {isResetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in"
          dir="rtl"
        >
          <div className="bg-card border border-border rounded-2xl shadow-soft-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-brand-cyan-500/10 text-brand-cyan-600 dark:text-brand-cyan-400 flex items-center justify-center">
                  <KeyRound className="w-4 h-4" />
                </div>
                <h3 className="text-base font-bold text-foreground">استعادة كلمة المرور</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsResetOpen(false);
                  setResetMsg(null);
                  setResetError(null);
                }}
                className="text-muted-foreground hover:text-foreground p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              أدخل اسم المستخدم أو البريد الإلكتروني المسجل في النظام، وسنرسل لك رابطاً لإعادة ضبط كلمة المرور.
            </p>

            {resetError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{resetError}</span>
              </div>
            )}

            {resetMsg && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{resetMsg}</span>
              </div>
            )}

            {!resetMsg ? (
              <form onSubmit={handlePasswordReset} className="space-y-3 pt-1">
                <div>
                  <label className="text-xs font-semibold text-foreground">
                    اسم المستخدم أو البريد الإلكتروني
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    required
                    placeholder="user@example.com أو username"
                    value={resetIdentifier}
                    onChange={(e) => setResetIdentifier(e.target.value)}
                    className="w-full mt-1 px-3 py-2 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-brand-cyan-500 text-left"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsResetOpen(false)}
                    className="text-xs"
                  >
                    إلغاء
                  </Button>
                  <Button
                    type="submit"
                    variant="cyan"
                    size="sm"
                    disabled={resetBusy}
                    className="text-xs font-bold"
                  >
                    {resetBusy ? 'جارٍ الإرسال…' : 'إرسال رابط الاستعادة'}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="pt-2 text-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setIsResetOpen(false);
                    setResetMsg(null);
                  }}
                  className="text-xs font-bold w-full"
                >
                  العودة لتسجيل الدخول
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="w-full max-w-5xl mx-auto py-3 text-center text-xs text-muted-foreground border-t border-border/50 z-10">
        جميع الحقوق محفوظة © {new Date().getFullYear()} منصة يلا سنتر — تأمين سحابي متعدد المراكز
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-screen bg-background flex items-center justify-center p-6 text-sm text-muted-foreground"
          dir="rtl"
        >
          جارٍ تهيئة بوابة الدخول السحابية…
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

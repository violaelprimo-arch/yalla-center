'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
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
  getFirebaseClientServices,
  signInFirebaseGoogle,
  signInFirebaseStaff,
} from '@/lib/firebase/client';
import { getArabicAuthErrorMessage } from '@/lib/firebase/errors';

function loginDestination(requested: string | null, fallback: string) {
  if (!requested || !requested.startsWith('/') || /[\\\u0000-\u001f]/.test(requested)) return fallback;
  try {
    const target = new URL(requested, window.location.origin);
    const root = fallback.split('/')[1];
    if (target.origin !== window.location.origin || !['owner', 'center', 'teacher'].includes(root)) return fallback;
    const base = root === 'owner' ? '/owner' : fallback.split('/').slice(0, 3).join('/');
    if (target.pathname !== base && !target.pathname.startsWith(base + '/')) return fallback;
    return target.pathname + target.search + target.hash;
  } catch {
    return fallback;
  }
}

async function authRequest(path: string, body: object) {
  if (navigator.onLine === false) throw new Error('الجهاز غير متصل بالإنترنت. اتصل بالشبكة ثم أعد المحاولة.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(path, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: controller.signal,
    });
    if (res.status >= 500) {
      const failure = await res.json().catch(() => null);
      if (res.status === 503 && failure?.error === 'تعذّر التحقق من اسم المستخدم. جرّب البريد الإلكتروني المسجل أو أعد المحاولة لاحقًا.') {
        throw new Error(failure.error);
      }
      throw new Error('خدمة الحسابات غير متاحة مؤقتًا. حاول مرة أخرى بعد قليل.');
    }
    if (res.status === 429) throw new Error('محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.');
    const data = await res.json();
    if (!data || typeof data !== 'object') throw new Error('استجابة غير مكتملة من الخادم. أعد المحاولة.');
    if (!res.ok) throw new Error(getArabicAuthErrorMessage(data.error || 'تعذّر إتمام الطلب.'));
    return data;
  } catch (err) {
    if (controller.signal.aborted) throw new Error('انتهت مهلة الاتصال بعد ٢٠ ثانية. تحقق من الشبكة ثم أعد المحاولة.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function saveSessionToken(token: string) {
  try { sessionStorage.setItem('yc_id_token', token); } catch { /* HttpOnly session remains available. */ }
}

function LoginForm() {
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Password Reset Modal State
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  const enterPortal = (data: { defaultRedirectUrl: string; user: { displayName: string } }) => {
    const destination = loginDestination(redirectParam, data.defaultRedirectUrl);
    setSuccessMsg(`مرحبًا بك، ${data.user.displayName}. جارٍ تحويلك إلى بوابتك...`);
    window.location.replace(destination);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || googleBusy) return;
    if (!identifier.trim() || !password) {
      setErrorMsg('يرجى إدخال اسم المستخدم أو البريد الإلكتروني وكلمة المرور');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const data = await authRequest('/api/auth/login', { identifier: identifier.trim(), password });
      if (!data.authenticated || !data.user || !data.defaultRedirectUrl) {
        throw new Error('تعذّر تحديد بوابة الحساب. يرجى إعادة المحاولة.');
      }
      if (data.idToken) saveSessionToken(data.idToken);
      if (data.idToken && data.user.email) {
        // The server has already set the session cookie. Limit optional browser persistence.
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            signInFirebaseStaff(data.user.email, password).catch(() => undefined),
            new Promise<void>(resolve => { timer = setTimeout(resolve, 5000); }),
          ]);
        } finally { clearTimeout(timer); }
      }
      enterPortal(data);
    } catch (err) {
      setErrorMsg(getArabicAuthErrorMessage(err, 'تعذّر الاتصال بخدمة تسجيل الدخول. تحقق من الشبكة ثم أعد المحاولة.'));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (busy || googleBusy) return;
    setGoogleBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await signInFirebaseGoogle();
      const currentUser = getFirebaseClientServices()?.auth.currentUser;
      if (!currentUser) throw new Error('لم يكتمل تسجيل الدخول بحساب Google.');
      const idToken = await currentUser.getIdToken();
      const data = await authRequest('/api/auth/login', { idToken });
      if (!data.authenticated || !data.user || !data.defaultRedirectUrl) {
        throw new Error('تعذّر التحقق من صلاحيات الحساب.');
      }
      saveSessionToken(idToken);
      enterPortal(data);
    } catch (err) {
      setErrorMsg(getArabicAuthErrorMessage(err, 'تعذّر إتمام تسجيل الدخول بحساب Google'));
    } finally {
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
      const data = await authRequest('/api/auth/reset-password', { identifier: resetIdentifier.trim() });
      if (!data.success) throw new Error('لم يكتمل طلب الاستعادة.');
      setResetMsg(
        data.message ||
          'إذا كان هذا الحساب مسجلاً لدينا، فستصلك تعليمات استعادة كلمة المرور عبر البريد الإلكتروني.'
      );
    } catch (err) {
      setResetError(getArabicAuthErrorMessage(err, 'تعذّر إرسال طلب الاستعادة. حاول مجددًا لاحقًا.'));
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

          {/* Feedback messages */}
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span role="alert">{errorMsg}</span>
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

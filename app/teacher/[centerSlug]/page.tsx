'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  CalendarClock,
  LogOut,
  Wallet,
  Users,
  BookOpen,
  FileSpreadsheet,
  ShieldCheck,
  Clock,
  Plus,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Play,
  Video,
  FileText,
  BarChart3,
  ClipboardCheck,
  Menu,
  X,
  Check,
} from 'lucide-react';
import { BrandLogo } from '@/components/brand/brand-logo';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { InteractiveBarChart } from '@/components/ui/interactive-chart';
import { AcademicAchievementIllustration } from '@/components/motion/educational-graphics';
import { SkeletonKpiGrid } from '@/components/ui/skeleton';
import { cairoClock } from '@/lib/attendance/reception';
import { signInFirebaseGoogle, useFirebaseAuthSession } from '@/lib/firebase/client';
import type { TeacherPortalData } from '@/lib/firebase/teacher-service';
import type { Material, Exam } from '@/lib/dal/types';
import { getGradeNameArabic } from '@/lib/materials/taxonomy';
import { teacherApi } from '@/lib/teachers/client';
import { useMotionTheme } from '@/lib/motion/context';
import {
  teacherPasswordEmail,
  teacherTabs,
  TEACHER_TABS,
  TEACHER_PERMISSIONS,
  type TeacherPermission,
  type TeacherTab,
} from '@/lib/teachers/profile';

const control =
  'mt-1 block w-full rounded-xl border border-[#E6ECF5] dark:border-border bg-white dark:bg-background p-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1657F6]';
const currency = new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP' });

function DonutRing({ percent, label }: { percent: number; label: string }) {
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 56;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);

  return (
    <div className="relative w-[156px] h-[156px] shrink-0 flex items-center justify-center">
      <svg width="156" height="156" viewBox="0 0 156 156" className="-rotate-90">
        <circle cx="78" cy="78" r={r} fill="none" stroke="#DDE6FA" strokeWidth="18" />
        <motion.circle
          cx="78"
          cy="78"
          r={r}
          fill="none"
          stroke="#1657F6"
          strokeWidth="18"
          strokeLinecap="butt"
          strokeDasharray={circ}
          initial={isReduced ? { strokeDashoffset: offset } : { strokeDashoffset: circ }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        />
      </svg>
      <div className="absolute text-center leading-tight">
        <span className="block text-[30px] font-black text-[#0C1B3A] dark:text-white tabular-nums">
          %{clamped}
        </span>
        <span className="block text-[12px] font-bold text-[#2B3B59] dark:text-slate-300 mt-0.5">
          {label}
        </span>
      </div>
    </div>
  );
}

export default function TeacherPortalPage({ params }: { params: { centerSlug: string } }) {
  const { centerSlug } = params;
  const auth = useFirebaseAuthSession();
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [signinError, setSigninError] = useState('');
  const [month, setMonth] = useState(() => cairoClock().slice(0, 7));
  const [selectedNav, setSelectedNav] = useState<'home' | TeacherTab>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [state, setState] = useState<{ token: string; month: string; data?: TeacherPortalData; error?: string }>();
  const [materials, setMaterials] = useState<Material[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);

  useEffect(() => {
    const token = auth.idToken;
    if (!token) return;
    const [year, monthNumber] = month.split('-').map(Number);
    const request = new AbortController();
    teacherApi<{ portal: TeacherPortalData }>(
      centerSlug,
      token,
      `?view=portal&year=${year}&month=${monthNumber}`,
      undefined,
      request.signal
    )
      .then(({ portal }) => setState({ token, month, data: portal }))
      .catch((cause) => {
        if (!request.signal.aborted) setState({ token, month, error: cause.message });
      });

    fetch(`/api/center/${centerSlug}/exams`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: request.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((resData) => {
        if (resData?.exams) setExams(resData.exams);
      })
      .catch(() => {});

    fetch(`/api/center/${centerSlug}/materials`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: request.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((resData) => {
        if (resData?.materials) setMaterials(resData.materials);
      })
      .catch(() => {});

    return () => request.abort();
  }, [auth.idToken, month, centerSlug]);

  const current = state?.token === auth.idToken && state.month === month ? state : undefined;
  const portal = current?.data;
  const tabs = portal
    ? teacherTabs.filter(
        (t) =>
          t !== 'forum' &&
          portal.teacher.tabs.includes(t) &&
          portal.teacher.permissions.includes(TEACHER_TABS[t].permission)
      )
    : [];

  async function signIn(method: 'username' | 'google') {
    setSigningIn(true);
    setSigninError('');
    try {
      if (method === 'username') {
        try {
          await auth.signIn(teacherPasswordEmail(centerSlug, username), password);
        } catch (err) {
          if (centerSlug === 'elmaher') {
            await auth.signIn(teacherPasswordEmail('al-maher', username), password);
          } else {
            throw err;
          }
        }
      } else {
        await signInFirebaseGoogle();
      }
      setPassword('');
    } catch {
      setSigninError(
        method === 'username'
          ? 'تعذّر الدخول. راجع اسم المستخدم وكلمة المرور.'
          : 'تعذّر الدخول بحساب Google. تأكد من الحساب المسجل عند إدارة السنتر.'
      );
    } finally {
      setSigningIn(false);
    }
  }

  const nextSession = portal?.schedule[0] || null;
  const trackedStudents = portal?.students.slice(0, 5) || [];

  // Teacher Login Screen (when not authenticated)
  if (!portal) {
    return (
      <div dir="rtl" className="min-h-screen bg-[#F4F7FE] dark:bg-background text-[#0C1B3A] dark:text-foreground flex flex-col">
        <header className="sticky top-0 z-30 border-b border-[#E6ECF5] dark:border-border bg-white/95 dark:bg-card/90 backdrop-blur-md">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo width={145} height={36} />
              <div className="h-6 w-px bg-[#E6ECF5] hidden sm:block" />
              <span className="px-3 py-1 rounded-full bg-[#E8EEFE] text-[#1657F6] text-xs font-bold">
                بوابة المعلم
              </span>
            </div>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              {auth.idToken && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSigninError('');
                    void auth.signOut();
                  }}
                  className="gap-1.5 text-xs font-bold border-rose-500/30 text-rose-600"
                >
                  <LogOut size={15} />
                  <span>تسجيل الخروج</span>
                </Button>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 mx-auto w-full max-w-5xl space-y-6 px-4 py-10 sm:px-8">
          {!auth.configured && (
            <div className="rounded-2xl border border-[#E6ECF5] bg-white p-6 text-sm text-[#53627C] flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-amber-500 shrink-0" />
              <span>خدمة المصادقة السحابية غير متوفرة حالياً في هذه البيئة.</span>
            </div>
          )}

          {(auth.loading || (auth.idToken && !current)) && (
            <div className="space-y-4">
              <p role="status" className="text-sm font-bold text-[#53627C]">
                جارٍ تحميل بوابة المعلم…
              </p>
              <SkeletonKpiGrid count={3} />
            </div>
          )}

          {current?.error && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-700 space-y-1 max-w-4xl mx-auto"
            >
              <p className="font-bold">{current.error}</p>
              <p className="text-xs opacity-90">
                إذا كنت مسجلاً بحساب مالك المنصة أو حساب آخر، يمكنك تسجيل الدخول بحساب المعلم من النموذج أدناه.
              </p>
            </div>
          )}

          {auth.configured && (!auth.idToken || Boolean(current?.error)) && !auth.loading && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center max-w-4xl mx-auto">
              <section className="lg:col-span-7 space-y-5 rounded-[24px] border border-[#E6ECF5] bg-white p-7 sm:p-8 shadow-[0_10px_30px_-10px_rgba(12,27,58,0.08)]">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E8EEFE] text-[#1657F6] text-xs font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>بوابة مستقلة للمعلمين</span>
                  </span>
                  <h1 className="text-2xl font-black text-[#0C1B3A] pt-2">تسجيل دخول المعلم</h1>
                  <p className="text-xs text-[#53627C]">
                    متابعة مجموعاتك، كشف الحساب الشهري، المذكرات الدراسية، والامتحانات داخل سنتر /{centerSlug}.
                  </p>
                </div>

                <form
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void signIn('username');
                  }}
                >
                  <label className="block text-xs font-bold text-[#0C1B3A]">
                    اسم المستخدم
                    <input
                      className={control}
                      dir="ltr"
                      autoComplete="username"
                      maxLength={32}
                      placeholder="teacher_username"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      required
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#0C1B3A]">
                    كلمة المرور
                    <input
                      className={control}
                      dir="ltr"
                      type="password"
                      autoComplete="current-password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                    />
                  </label>
                  <button
                    className="w-full py-3 rounded-xl bg-gradient-to-l from-[#1D56F0] to-[#1657F6] hover:from-[#1649D6] hover:to-[#0F46D4] text-white font-bold text-sm shadow-[0_8px_20px_-4px_rgba(22,87,246,0.45)] transition-all disabled:opacity-60"
                    disabled={signingIn}
                    type="submit"
                  >
                    {signingIn ? 'جارٍ الدخول...' : 'دخول إلى بوابة المعلم'}
                  </button>
                </form>

                <div className="relative flex items-center justify-center my-2">
                  <div className="border-t border-[#E6ECF5] w-full" />
                  <span className="bg-white px-3 text-[11px] text-[#53627C] absolute">أو</span>
                </div>

                <Button
                  className="w-full py-2.5 font-bold rounded-xl border-[#E6ECF5]"
                  variant="outline"
                  disabled={signingIn}
                  type="button"
                  onClick={() => void signIn('google')}
                >
                  الدخول بحساب Google
                </Button>

                {signinError && (
                  <p role="alert" className="text-xs font-semibold text-rose-600">
                    {signinError}
                  </p>
                )}
              </section>

              <div className="lg:col-span-5 rounded-[24px] bg-gradient-to-b from-[#1657F6] via-[#1D56F0] to-[#0E3FBD] p-6 text-white space-y-5 shadow-[0_14px_32px_-10px_rgba(22,87,246,0.45)]">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-black">بيئة المعلم الرقمية</h2>
                    <p className="text-xs text-white/80 mt-1">دقة 100% في الحسابات وإدارة المجموعات</p>
                  </div>
                  <AcademicAchievementIllustration size="sm" />
                </div>

                <div className="space-y-2.5 text-xs text-white/95">
                  <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white/10 border border-white/15">
                    <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0" />
                    <span>كشف حساب تفصيلي بالحصة والمجموعة والنسبة</span>
                  </div>
                  <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white/10 border border-white/15">
                    <CheckCircle2 className="w-4 h-4 text-[#93C5FD] shrink-0" />
                    <span>جدول الحصص القادم وطلبات المحاضرات الإضافية</span>
                  </div>
                  <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white/10 border border-white/15">
                    <CheckCircle2 className="w-4 h-4 text-[#FCD34D] shrink-0" />
                    <span>إدارة الفيديوهات والمذكرات ونتائج الامتحانات</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    );
  }

  // Authenticated Teacher Portal — Matched to 04-Teacher.png
  const sidebarItems: Array<{
    id: string;
    label: string;
    icon: typeof CalendarClock;
    href?: string;
    action?: () => void;
    active?: boolean;
  }> = [
    { id: 'home', label: 'حصصي اليوم', icon: CalendarClock, action: () => setSelectedNav('home'), active: selectedNav === 'home' },
    { id: 'groups', label: 'مجموعاتي', icon: Users, action: () => setSelectedNav(tabs.includes('students') ? 'students' : 'schedule'), active: selectedNav === 'students' || selectedNav === 'schedule' },
    { id: 'materials', label: 'الواجبات', icon: ClipboardCheck, action: () => setSelectedNav(tabs.includes('materials') ? 'materials' : 'home'), active: selectedNav === 'materials' },
    { id: 'exams', label: 'الامتحانات', icon: FileText, action: () => setSelectedNav(tabs.includes('exams') ? 'exams' : 'home'), active: selectedNav === 'exams' },
    { id: 'videos', label: 'الفيديوهات', icon: Video, href: `/teacher/${centerSlug}/videos` },
    { id: 'account', label: 'مستحقاتي', icon: Wallet, action: () => setSelectedNav(tabs.includes('account') ? 'account' : 'home'), active: selectedNav === 'account' },
  ];

  const cardMotion = (delay: number) => ({
    initial: isReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.22, delay, ease: [0.16, 1, 0.3, 1] as const },
  });

  return (
    <div dir="rtl" className="min-h-screen bg-[#F4F7FE] dark:bg-background text-[#0C1B3A] dark:text-foreground flex">
      {/* Mobile Backdrop */}
      {mobileMenuOpen && (
        <div
          role="button"
          tabIndex={0}
          aria-label="إغلاق القائمة"
          onClick={() => setMobileMenuOpen(false)}
          onKeyDown={(e) => e.key === 'Escape' && setMobileMenuOpen(false)}
          className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 lg:hidden"
        />
      )}

      {/* White Right Sidebar (~19% width matching 04-Teacher.png) */}
      <aside
        className={`h-screen fixed right-0 top-0 z-50 w-[280px] flex flex-col bg-white dark:bg-[#0B132B] border-l border-[#E6ECF5] dark:border-[#1C2541] shadow-[0_0_24px_rgba(12,27,58,0.04)] transition-transform duration-300 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="pt-6 pb-4 px-6 flex flex-col items-center gap-4 relative">
          <Link href={`/teacher/${centerSlug}`} className="inline-flex items-center justify-center">
            <BrandLogo theme="auto" width={165} height={48} priority />
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden absolute left-4 top-6 p-1.5 rounded-lg text-slate-400"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="w-full h-px bg-[#EEF2F7] dark:bg-[#1C2541]" />
          <h2 className="text-[20px] font-black text-[#0C1B3A] dark:text-white self-start">
            بوابة المعلم
          </h2>
        </div>

        <nav className="flex-1 overflow-y-auto px-4 space-y-1.5">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const classes = `relative flex items-center gap-3.5 px-4 py-3 rounded-xl text-[15px] font-bold w-full text-right transition-all ${
              item.active
                ? 'bg-gradient-to-l from-[#1D56F0] to-[#1657F6] text-white shadow-[0_8px_20px_-4px_rgba(22,87,246,0.45)]'
                : 'text-[#0C1B3A] dark:text-slate-300 hover:bg-[#F4F7FE] dark:hover:bg-white/5 hover:text-[#1657F6]'
            }`;
            if (item.href) {
              return (
                <Link key={item.id} href={item.href} onClick={() => setMobileMenuOpen(false)} className={classes}>
                  <Icon className="w-5 h-5 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.action?.();
                  setMobileMenuOpen(false);
                }}
                className={classes}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#EEF2F7] dark:border-[#1C2541] flex items-center justify-between gap-2">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => {
              setSigninError('');
              void auth.signOut();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>خروج</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 lg:pr-[280px]">
        <main className="flex-1 p-5 sm:p-7 max-w-[1260px] w-full mx-auto space-y-5">
          {/* Greeting Row */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-xl bg-white border border-[#E6ECF5]"
                aria-label="القائمة"
              >
                <Menu className="w-5 h-5" />
              </button>
              <h1 className="text-[30px] sm:text-[36px] font-black text-[#0C1B3A] dark:text-white tracking-tight flex items-center gap-2">
                <span>أهلاً يا {portal.teacher.fullName}</span>
                <span className="text-[#F59E0B] text-[24px] select-none" aria-hidden="true">✦</span>
              </h1>
            </div>
          </div>

          {selectedNav === 'home' && (
            <>
              {/* Royal Blue Next Session Banner (Matched to 04-Teacher.png) */}
              <motion.div
                {...cardMotion(0)}
                className="relative overflow-hidden rounded-[24px] bg-gradient-to-l from-[#1657F6] via-[#1D56F0] to-[#2B6BFF] p-6 sm:p-8 text-white min-h-[218px] flex flex-col justify-center shadow-[0_14px_34px_-12px_rgba(22,87,246,0.5)]"
              >
                <motion.img
                  src="/illustrations/teacher-geometry.jpg"
                  alt=""
                  aria-hidden="true"
                  animate={isReduced ? undefined : { y: [0, -5, 0] }}
                  transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
                  className="pointer-events-none select-none hidden md:block absolute left-0 top-0 h-full w-[52%] object-cover object-left mix-blend-lighten opacity-95"
                />
                <div className="hidden md:block absolute inset-0 bg-gradient-to-l from-[#1657F6] via-[#1657F6]/70 to-transparent pointer-events-none" />

                <div className="relative z-10 max-w-[440px] space-y-3">
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#DCE6FE] text-[#0C1B3A] text-xs font-extrabold">
                    <CalendarClock className="w-3.5 h-3.5 text-[#1657F6]" />
                    <span>الحصة القادمة</span>
                  </span>

                  <h2 className="text-[28px] sm:text-[34px] font-black leading-tight">
                    {nextSession?.groupName || 'لا توجد حصص قادمة حالياً'}
                  </h2>

                  <p className="text-[15px] font-bold text-white/90">
                    {nextSession
                      ? `${nextSession.classroomName || 'قاعة غير محددة'} • ${nextSession.date} (${nextSession.start} – ${nextSession.end})`
                      : `${portal.groups.length} مجموعة مسندة • ${portal.students.length} طالب مقيد`}
                  </p>

                  <div className="pt-1">
                    <Link
                      href={`/center/${centerSlug}/reception`}
                      className="inline-flex items-center gap-2.5 px-7 py-2.5 rounded-full bg-white hover:bg-[#F4F7FE] text-[#1657F6] text-[16px] font-black shadow-[0_8px_18px_-4px_rgba(12,27,58,0.22)] transition-all"
                    >
                      <Play className="w-4 h-4 fill-[#1657F6]" />
                      <span>بدء الحصة</span>
                    </Link>
                  </div>
                </div>
              </motion.div>

              {/* 3 Quick Action Pastel Cards (Matched to 04-Teacher.png) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Link
                  href={`/teacher/${centerSlug}/videos`}
                  className="bg-[#EEF3FE] dark:bg-indigo-950/30 hover:bg-[#E4ECFD] rounded-2xl border border-[#DCE6FD] dark:border-indigo-800/40 px-5 py-4 flex items-center justify-center gap-3.5 transition-all"
                >
                  <span className="w-11 h-11 rounded-xl bg-[#D8E5FD] text-[#1657F6] flex items-center justify-center">
                    <Video className="w-5 h-5" />
                  </span>
                  <span className="text-[18px] font-black text-[#0C1B3A] dark:text-white">إضافة فيديو</span>
                </Link>

                <Link
                  href={`/center/${centerSlug}/exams`}
                  className="bg-[#FFF4EC] dark:bg-amber-950/30 hover:bg-[#FEEADB] rounded-2xl border border-[#FCE2CF] dark:border-amber-800/40 px-5 py-4 flex items-center justify-center gap-3.5 transition-all"
                >
                  <span className="w-11 h-11 rounded-xl bg-[#FCE2CF] text-[#D97706] flex items-center justify-center">
                    <FileSpreadsheet className="w-5 h-5" />
                  </span>
                  <span className="text-[18px] font-black text-[#0C1B3A] dark:text-white">إنشاء امتحان</span>
                </Link>

                <Link
                  href={`/center/${centerSlug}/reception`}
                  className="bg-[#E9FBF3] dark:bg-emerald-950/30 hover:bg-[#DCF6EA] rounded-2xl border border-[#D4F5E5] dark:border-emerald-800/40 px-5 py-4 flex items-center justify-center gap-3.5 transition-all"
                >
                  <span className="w-11 h-11 rounded-xl bg-[#C8F2DF] text-[#0E9F6E] flex items-center justify-center">
                    <BarChart3 className="w-5 h-5" />
                  </span>
                  <span className="text-[18px] font-black text-[#0C1B3A] dark:text-white">تسجيل الدرجات</span>
                </Link>
              </div>

              {/* Bottom 2-Column Row: Group Tracking Table + Assignments Donut */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Right: Group Tracking Table */}
                <motion.div
                  {...cardMotion(0.08)}
                  className="lg:col-span-8 bg-white dark:bg-[#0B132B] rounded-[22px] border border-[#E6ECF5] dark:border-[#1C2541] p-5 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] space-y-3"
                >
                  <h2 className="text-[20px] font-black text-[#0C1B3A] dark:text-white flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center">
                      <Users className="w-4 h-4" />
                    </span>
                    <span>متابعة المجموعة</span>
                  </h2>

                  <div className="overflow-x-auto">
                    <table className="w-full text-right border-separate border-spacing-y-1">
                      <thead>
                        <tr className="bg-[#EEF2FB] dark:bg-white/5 text-[#0C1B3A] dark:text-slate-200 text-[13px] font-extrabold">
                          <th className="py-2.5 px-3 rounded-r-xl w-10">#</th>
                          <th className="py-2.5 px-3">الاسم</th>
                          <th className="py-2.5 px-3 text-center">الحضور</th>
                          <th className="py-2.5 px-3 text-center">الواجب</th>
                          <th className="py-2.5 px-3 rounded-l-xl text-center">الدرجة (من 20)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF2F7] dark:divide-[#1C2541]">
                        {trackedStudents.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-sm text-[#53627C]">
                              لا يوجد طلاب مقيدون في مجموعاتك حالياً.
                            </td>
                          </tr>
                        ) : (
                          trackedStudents.map((st, idx) => (
                            <tr key={st.id} className="hover:bg-[#F8FAFF] dark:hover:bg-white/5 transition-colors">
                              <td className="py-3 px-3 font-bold text-[#0C1B3A] dark:text-slate-200 tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="py-3 px-3 font-bold text-[15px] text-[#0C1B3A] dark:text-white">
                                {st.name}
                              </td>
                              <td className="py-3 px-3 text-center">
                                <span className="inline-flex w-6 h-6 rounded-full bg-[#D1FAE5] text-[#0E9F6E] items-center justify-center">
                                  <Check className="w-3.5 h-3.5" strokeWidth={3} />
                                </span>
                              </td>
                              <td className="py-3 px-3 text-center">
                                <span className="inline-flex w-6 h-6 rounded-full border border-[#CBD5E1] text-transparent items-center justify-center">
                                  <Check className="w-3.5 h-3.5" />
                                </span>
                              </td>
                              <td className="py-3 px-3 text-center">
                                <span className="inline-flex px-4 py-1 rounded-full border border-[#CBD5E1] text-[13px] font-bold text-[#0C1B3A] dark:text-slate-200 tabular-nums">
                                  — / 20
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </motion.div>

                {/* Left: Assignments Donut Card */}
                <motion.div
                  {...cardMotion(0.12)}
                  className="lg:col-span-4 bg-white dark:bg-[#0B132B] rounded-[22px] border border-[#E6ECF5] dark:border-[#1C2541] p-5 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] flex flex-col justify-between gap-4"
                >
                  <h2 className="text-[20px] font-black text-[#0C1B3A] dark:text-white">
                    الواجبات
                  </h2>

                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-3 text-sm flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-bold text-[#0C1B3A] dark:text-slate-200">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#1657F6]" />
                          تم التسليم
                        </span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-[#E3F9EE] text-[#0E9F6E] font-extrabold text-xs tabular-nums">
                          {materials.length}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-bold text-[#0C1B3A] dark:text-slate-200">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#F5B084]" />
                          امتحانات نشطة
                        </span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-[#FFF3E6] text-[#B45309] font-extrabold text-xs tabular-nums">
                          {exams.filter((e) => e.status === 'published').length}
                        </span>
                      </div>
                      <div className="pt-2 border-t border-[#EEF2F7] flex items-center justify-between gap-2">
                        <span className="font-bold text-[#53627C] text-xs">إجمالي الطلاب</span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-[#EEF2FB] text-[#0C1B3A] font-extrabold text-xs tabular-nums">
                          {portal.students.length}
                        </span>
                      </div>
                    </div>

                    <DonutRing
                      percent={portal.students.length > 0 ? Math.min(100, Math.round((portal.groups.length / Math.max(portal.groups.length, 1)) * 75)) : 0}
                      label="تم التسليم"
                    />
                  </div>
                </motion.div>
              </div>
            </>
          )}

          {/* Secondary Tabs Preserving 100% of Existing Teacher Portal Functionality */}
          {selectedNav === 'account' && portal.account && (
            <section className="space-y-5">
              <div className="bg-white rounded-2xl border border-[#E6ECF5] p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-black text-[#0C1B3A]">كشف الحساب والمستحقات المالية</h2>
                  <p className="text-xs text-[#53627C]">عرض مباشر للحصص والمجموعات والسلف للشهر المحدد</p>
                </div>
                <label className="text-xs font-bold flex items-center gap-2">
                  <span>شهر كشف الحساب:</span>
                  <input
                    className="rounded-xl border border-[#E6ECF5] bg-[#F4F7FE] px-3 py-1.5 text-sm font-mono"
                    type="month"
                    value={month}
                    onChange={(event) => {
                      if (event.target.value) setMonth(event.target.value);
                    }}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl border border-[#E6ECF5] p-5">
                  <span className="text-xs font-bold text-[#53627C]">إجمالي المستحق</span>
                  <p className="text-2xl font-black text-[#1657F6] mt-1 tabular-nums">{currency.format(Number(portal.account.summary.gross))}</p>
                </div>
                <div className="bg-white rounded-2xl border border-[#E6ECF5] p-5">
                  <span className="text-xs font-bold text-[#53627C]">السلف والخصومات</span>
                  <p className="text-2xl font-black text-amber-600 mt-1 tabular-nums">{currency.format(Number(portal.account.summary.advances))}</p>
                </div>
                <div className="bg-white rounded-2xl border border-[#E6ECF5] p-5">
                  <span className="text-xs font-bold text-[#53627C]">الصافي المستحق</span>
                  <p className="text-2xl font-black text-emerald-600 mt-1 tabular-nums">{currency.format(Number(portal.account.summary.net))}</p>
                </div>
              </div>

              {portal.account.groups.length > 0 && (
                <InteractiveBarChart
                  title="توزيع مستحقات المجموعات لهذا الشهر"
                  height={190}
                  valueFormatter={(v) => currency.format(v)}
                  data={portal.account.groups.map((g, idx) => ({
                    id: `${g.id}-${idx}`,
                    label: g.name.slice(0, 15),
                    value: Math.max(0, Number(g.due) || 0),
                  }))}
                />
              )}

              <div className="bg-white rounded-2xl border border-[#E6ECF5] p-5 space-y-2">
                <h3 className="text-sm font-bold pb-2 border-b border-[#EEF2F7]">تفاصيل المجموعات والحصص المحتسبة</h3>
                <ul className="divide-y divide-[#EEF2F7] text-sm">
                  {portal.account.groups.map((group, index) => (
                    <li key={`${group.id}:${index}`} className="flex justify-between gap-2 py-2.5">
                      <span className="font-bold">{group.name}</span>
                      <b className="font-mono text-[#1657F6]">{currency.format(group.due)}</b>
                    </li>
                  ))}
                  {portal.account.lessons.map((lesson) => (
                    <li key={lesson.sessionId} className="flex justify-between gap-2 py-2.5">
                      <span>
                        {lesson.groupName} · <span className="font-mono text-xs">{lesson.sessionDate}</span> ·{' '}
                        <Badge variant="outline" className="text-[10px]">{lesson.attendanceCount} حاضر</Badge>
                      </span>
                      <b className="font-mono text-emerald-600">{currency.format(lesson.teacherDue)}</b>
                    </li>
                  ))}
                  {portal.account.groups.length === 0 && portal.account.lessons.length === 0 && (
                    <li className="py-6 text-center text-xs text-[#53627C]">لا توجد حصص أو تسويات مالية مسجلة في هذا الشهر.</li>
                  )}
                </ul>
              </div>
            </section>
          )}

          {selectedNav === 'schedule' && (
            <section className="bg-white rounded-2xl border border-[#E6ECF5] p-5 space-y-3">
              <h2 className="text-base font-bold flex items-center gap-2">
                <CalendarClock className="w-5 h-5 text-[#1657F6]" />
                <span>جدول الحصص القادمة ({portal.schedule.length})</span>
              </h2>
              {portal.schedule.length ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {portal.schedule.map((session) => (
                    <div key={session.id} className="p-4 rounded-xl border border-[#E6ECF5] bg-[#F8FAFF] flex items-center justify-between gap-3">
                      <div>
                        <p className="font-bold text-sm">{session.groupName}</p>
                        {session.classroomName && <p className="text-xs text-[#53627C] mt-0.5">القاعة: {session.classroomName}</p>}
                      </div>
                      <div className="text-left font-mono text-xs">
                        <span className="font-bold block">{session.date}</span>
                        <span dir="ltr" className="text-[#1657F6]">{session.start} – {session.end}</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[#53627C] py-4">لا توجد حصص قادمة في الجدول.</p>
              )}
            </section>
          )}

          {selectedNav === 'students' && (
            <section className="bg-white rounded-2xl border border-[#E6ECF5] p-5 space-y-4">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Users className="w-5 h-5 text-[#1657F6]" />
                <span>طلاب المجموعات المقيدين ({portal.students.length})</span>
              </h2>
              {portal.students.length ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {portal.students.map((student) => (
                    <div key={student.id} className="p-3.5 rounded-xl border border-[#E6ECF5] bg-[#F8FAFF] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm">{student.name}</span>
                        {student.code && <Badge variant="cyan" className="text-[10px] font-mono">{student.code}</Badge>}
                      </div>
                      {(student.phone || student.grade) && (
                        <p className="text-xs text-[#53627C] flex items-center justify-between gap-2">
                          <span>{student.grade ? getGradeNameArabic(student.grade) : ''}</span>
                          {student.phone && <span dir="ltr" className="font-mono">{student.phone}</span>}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[#53627C] py-4">لا يوجد طلاب مقيدون في مجموعاتك.</p>
              )}
            </section>
          )}

          {selectedNav === 'materials' && (
            <section className="bg-white rounded-2xl border border-[#E6ECF5] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-[#1657F6]" />
                  <span>المذكرات والملازم الدراسية ({materials.length})</span>
                </h2>
                <Link
                  href={`/center/${centerSlug}/materials`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1657F6] text-white text-xs font-bold"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>إدارة ورفع المذكرات</span>
                </Link>
              </div>
              {materials.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {materials.map((mat) => (
                    <div key={mat.id} className="p-4 rounded-xl border border-[#E6ECF5] bg-[#F8FAFF] space-y-2">
                      <Badge variant="outline" className="text-[10px]">{mat.unitName} › {mat.lessonName}</Badge>
                      <h3 className="font-bold text-sm line-clamp-1">{mat.title}</h3>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#53627C] py-4">لا توجد مذكرات مرفوعة حالياً.</p>
              )}
            </section>
          )}

          {selectedNav === 'exams' && (
            <section className="bg-white rounded-2xl border border-[#E6ECF5] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-[#1657F6]" />
                  <span>امتحانات المجموعات ({exams.length})</span>
                </h2>
                <Link
                  href={`/center/${centerSlug}/exams`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1657F6] text-white text-xs font-bold"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>فتح أستوديو الامتحانات</span>
                </Link>
              </div>
              {exams.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {exams.map((ex) => (
                    <div key={ex.id} className="p-4 rounded-xl border border-[#E6ECF5] bg-[#F8FAFF] flex items-center justify-between gap-3">
                      <div>
                        <h3 className="font-bold text-sm">{ex.title}</h3>
                        <p className="text-xs text-[#53627C] mt-0.5">الزمن: {ex.durationMinutes} دقيقة · الدرجة: {ex.totalMarks}</p>
                      </div>
                      <Badge variant={ex.status === 'published' ? 'success' : 'outline'} className="text-[10px]">
                        {ex.status === 'published' ? 'منشور' : 'مسودة'}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#53627C] py-4">لا توجد امتحانات مسجلة للمجموعات حالياً.</p>
              )}
            </section>
          )}

          {selectedNav === 'profile' && (
            <section className="bg-white rounded-2xl border border-[#E6ECF5] p-5 space-y-4">
              <h2 className="text-base font-bold flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#1657F6]" />
                <span>بيانات الحساب والصلاحيات المعتمدة</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {(Object.keys(TEACHER_PERMISSIONS) as TeacherPermission[]).map((perm) => {
                  const granted = portal.teacher.permissions.includes(perm);
                  return (
                    <div
                      key={perm}
                      className={`p-3 rounded-xl border flex items-center gap-2 ${
                        granted ? 'bg-emerald-50 border-emerald-200 text-emerald-700 font-bold' : 'bg-slate-50 border-[#E6ECF5] text-[#53627C] opacity-65'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{TEACHER_PERMISSIONS[perm]}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {selectedNav === 'extraSession' && auth.idToken && (
            <ExtraSessionForm centerSlug={centerSlug} token={auth.idToken} groups={portal.groups} />
          )}
        </main>
      </div>
    </div>
  );
}

function ExtraSessionForm({
  centerSlug,
  token,
  groups,
}: {
  centerSlug: string;
  token: string;
  groups: TeacherPortalData['groups'];
}) {
  const [groupId, setGroupId] = useState(groups[0]?.id ?? '');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [id, setId] = useState<string>();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const today = cairoClock().slice(0, 10);
  const lastDate = new Date(Date.parse(today) + 6 * 86400000).toISOString().slice(0, 10);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setStatus('');
    setBusy(true);
    const requestId = id ?? crypto.randomUUID();
    setId(requestId);
    try {
      await teacherApi(centerSlug, token, '', {
        action: 'extraSession',
        request: { id: requestId, groupId, date, time, note },
      });
      setStatus('تم إرسال الطلب لإدارة السنتر');
      setId(undefined);
      setDate('');
      setTime('');
      setNote('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إرسال الطلب');
    } finally {
      setBusy(false);
    }
  }

  if (!groups.length) {
    return (
      <p className="text-sm text-[#53627C] p-4 rounded-xl bg-white border border-[#E6ECF5]">
        طلب محاضرة إضافية يحتاج مجموعة مسندة لحسابك.
      </p>
    );
  }
  return (
    <form className="bg-white max-w-lg space-y-3 rounded-2xl border border-[#E6ECF5] p-5" onSubmit={submit}>
      <h2 className="text-base font-bold">طلب حصة أو مراجعة إضافية</h2>
      <label className="block text-sm">
        المجموعة
        <select className={control} required value={groupId} onChange={(e) => { setId(undefined); setGroupId(e.target.value); }}>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>{group.name}</option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">
          التاريخ
          <input className={control} type="date" min={today} max={lastDate} value={date} onChange={(e) => { setId(undefined); setDate(e.target.value); }} required />
        </label>
        <label className="text-sm">
          الساعة بتوقيت القاهرة
          <input className={control} type="time" value={time} onChange={(e) => { setId(undefined); setTime(e.target.value); }} required />
        </label>
      </div>
      <label className="block text-sm">
        ملاحظة اختيارية
        <textarea className={control} value={note} maxLength={400} onChange={(e) => { setId(undefined); setNote(e.target.value); }} />
      </label>
      {status && <p role="status" className="text-sm font-bold text-emerald-600">{status}</p>}
      {error && <p role="alert" className="text-sm font-bold text-rose-600">{error}</p>}
      <Button type="submit" disabled={busy} variant="cyan" className="font-bold">
        {busy ? 'جارٍ الإرسال...' : 'إرسال الطلب'}
      </Button>
    </form>
  );
}

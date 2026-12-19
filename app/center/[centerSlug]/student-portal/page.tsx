'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  GraduationCap,
  Calendar,
  Clock,
  BookOpen,
  CheckCircle2,
  FileText,
  Wallet,
  ExternalLink,
  Award,
  Bell,
  Play,
  ArrowLeft,
  Video,
  Home,
  ClipboardCheck,
  BarChart3,
  CreditCard,
  Check,
  Menu,
  X,
  Atom,
  Calculator,
  Sparkles,
  LogOut,
} from 'lucide-react';
import { useTenant } from '@/components/layout/tenant-provider';
import { BrandLogo } from '@/components/brand/brand-logo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { SkeletonKpiGrid } from '@/components/ui/skeleton';
import { getDataProvider } from '@/lib/dal/factory';
import { weeklySlots, GROUP_PRICING_LABELS } from '@/lib/timetable/group-schedule';
import { useMotionTheme } from '@/lib/motion/context';
import { signOutFirebaseStaff } from '@/lib/firebase/client';
import type {
  User,
  StudentEnrollmentDetail,
  StudentAttendanceDetail,
  Invoice,
  Material,
  Exam,
  ExamSubmission,
} from '@/lib/dal/types';

const DAY_NAMES: Record<number, string> = {
  0: 'الأحد',
  1: 'الإثنين',
  2: 'الثلاثاء',
  3: 'الأربعاء',
  4: 'الخميس',
  5: 'الجمعة',
  6: 'السبت',
};

function ProgressRing({ percent }: { percent: number }) {
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 60;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);

  return (
    <div className="relative w-[164px] h-[164px] shrink-0 flex items-center justify-center">
      <svg width="164" height="164" viewBox="0 0 164 164" className="-rotate-90">
        <circle cx="82" cy="82" r={r} fill="none" stroke="#DDE6FA" strokeWidth="18" />
        <motion.circle
          cx="82"
          cy="82"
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
        <span className="block text-[32px] font-black text-[#0C1B3A] dark:text-white tabular-nums">
          %{clamped}
        </span>
        <span className="block text-[11px] font-bold text-[#2B3B59] dark:text-slate-300 mt-0.5 leading-snug">
          معدل التقدّم
          <br />
          في دروسي
        </span>
      </div>
    </div>
  );
}

export default function StudentPortalPage() {
  const { tenant, currentUser, currentRole, masterData } = useTenant();
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;
  const token = masterData.auth.idToken;
  const dal = useMemo(() => getDataProvider(token || undefined), [token]);

  const [activeTab, setActiveTab] = useState<'overview' | 'timetable' | 'lessons' | 'tasks' | 'grades' | 'finance' | 'videos'>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [studentRecord, setStudentRecord] = useState<User | null>(null);
  const [enrollments, setEnrollments] = useState<StudentEnrollmentDetail[]>([]);
  const [attendance, setAttendance] = useState<StudentAttendanceDetail[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [submissions, setSubmissions] = useState<ExamSubmission[]>([]);
  const [checkedTasks, setCheckedTasks] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (process.env.NODE_ENV !== 'test' && !token) {
      if (!masterData.auth.loading) setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);

    dal.getUsers(tenant.id, { role: 'STUDENT' })
      .then(async (studentsList) => {
        if (!active) return;
        const matched =
          studentsList.find(
            (s) =>
              s.id === currentUser.id ||
              (currentUser.email && s.email?.toLowerCase() === currentUser.email.toLowerCase()) ||
              (currentUser.studentCode && s.studentCode === currentUser.studentCode)
          ) || (['PLATFORM_OWNER', 'CENTER_ADMIN'].includes(currentRole) ? studentsList[0] : null);

        setStudentRecord(matched || null);
        if (!matched) {
          setLoading(false);
          return;
        }

        const [enr, att, inv, mats, exms] = await Promise.all([
          dal.getStudentEnrollmentDetails(tenant.id, matched.id).catch(() => []),
          dal.getStudentAttendanceHistory(tenant.id, matched.id).catch(() => []),
          dal.getInvoices(tenant.id, { studentId: matched.id }).catch(() => []),
          dal.getMaterials(tenant.id, matched.grade ? { grade: matched.grade } : undefined).catch(() => []),
          dal.getExams(tenant.id, { status: 'published' }).catch(() => []),
        ]);

        if (!active) return;
        setEnrollments(enr);
        setAttendance(att);
        setInvoices(inv);
        setMaterials(mats);
        setExams(exms);

        const groupIds = [...new Set(enr.map((e) => e.groupId))];
        if (groupIds.length > 0) {
          const subBatches = await Promise.all(
            groupIds.map((gid) => dal.getStudentExamSubmissions(tenant.id, gid, matched.id).catch(() => []))
          );
          if (active) setSubmissions(subBatches.flat());
        }
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [dal, tenant.id, token, masterData.auth.loading, currentUser.id, currentUser.email, currentUser.studentCode, currentRole]);

  const presentCount = attendance.filter((a) => a.status === 'present' || a.status === 'late').length;
  const attendanceRate = attendance.length > 0 ? Math.round((presentCount / attendance.length) * 100) : 0;

  const avgGradePct = useMemo(() => {
    if (submissions.length === 0) return 0;
    const total = submissions.reduce((sum, s) => {
      if (typeof s.percentage === 'number') return sum + s.percentage;
      const ex = exams.find((e) => e.id === s.examId);
      return sum + (ex && ex.totalMarks > 0 ? (s.totalScore / ex.totalMarks) * 100 : s.totalScore);
    }, 0);
    return Math.round(total / submissions.length);
  }, [submissions, exams]);

  const overallProgress = submissions.length > 0 ? avgGradePct : attendanceRate;
  const latestMaterial = materials[0] || null;
  const todayTasks = useMemo(() => {
    const items: Array<{ id: string; title: string; subject: string; due: string; tone: 'green' | 'amber' | 'purple'; done: boolean }> = [];
    exams.slice(0, 2).forEach((ex) => {
      const done = submissions.some((s) => s.examId === ex.id);
      items.push({
        id: `exam-${ex.id}`,
        title: ex.title,
        subject: 'امتحان منشور',
        due: `${ex.durationMinutes} دقيقة`,
        tone: done ? 'green' : 'amber',
        done: checkedTasks[`exam-${ex.id}`] ?? done,
      });
    });
    materials.slice(0, 2).forEach((mat) => {
      items.push({
        id: `mat-${mat.id}`,
        title: mat.title,
        subject: mat.lessonName || mat.unitName || 'مذكرة دراسية',
        due: 'مراجعة الدرس',
        tone: 'purple',
        done: Boolean(checkedTasks[`mat-${mat.id}`]),
      });
    });
    return items.slice(0, 4);
  }, [exams, materials, submissions, checkedTasks]);

  const handleSignOut = async () => {
    await signOutFirebaseStaff();
    window.location.href = '/login';
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F7FE] p-8" dir="rtl">
        <SkeletonKpiGrid count={4} />
      </div>
    );
  }

  if (!studentRecord) {
    return (
      <div className="min-h-screen bg-[#F4F7FE] flex items-center justify-center p-6" dir="rtl">
        <div className="bg-white p-8 rounded-3xl border border-[#E6ECF5] text-center space-y-4 max-w-xl mx-auto shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-[#E8EEFE] text-[#1657F6] flex items-center justify-center mx-auto">
            <GraduationCap className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-black text-[#0C1B3A]">بوابة الطالب — {tenant.nameAr}</h1>
          <p className="text-sm text-[#53627C] leading-relaxed">
            لا يوجد ملف طالب نشط مرتبط بهذا الحساب في {tenant.nameAr} حالياً. سجّل الدخول بحساب الطالب المعتمد من إدارة السنتر لعرض الحصص والدرجات والمذكرات.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <Link href="/login">
              <Button variant="cyan" size="sm" className="font-bold">تسجيل الدخول بحساب الطالب</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const sidebarItems = [
    { id: 'overview', label: 'الرئيسية', icon: Home },
    { id: 'timetable', label: 'جدولي', icon: Calendar },
    { id: 'videos', label: 'دروسي', icon: Video },
    { id: 'tasks', label: 'واجباتي', icon: ClipboardCheck },
    { id: 'grades', label: 'امتحاناتي', icon: FileText },
    { id: 'lessons', label: 'مذكراتي', icon: BarChart3 },
    { id: 'finance', label: 'مدفوعاتي', icon: CreditCard },
  ] as const;

  const firstName = studentRecord.fullName.split(' ')[0] || studentRecord.fullName;

  const cardMotion = (delay: number) => ({
    initial: isReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.22, delay, ease: [0.16, 1, 0.3, 1] as const },
  });

  return (
    <div dir="rtl" className="min-h-screen bg-[#F4F7FE] dark:bg-background text-[#0C1B3A] dark:text-foreground flex">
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

      {/* White Right Sidebar (~20% width matching 05-Student.png) */}
      <aside
        className={`h-screen fixed right-0 top-0 z-50 w-[290px] flex flex-col bg-white dark:bg-[#0B132B] border-l border-[#E6ECF5] dark:border-[#1C2541] shadow-[0_0_24px_rgba(12,27,58,0.04)] transition-transform duration-300 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="pt-6 pb-4 px-6 flex flex-col items-center gap-3 relative">
          <Link href={`/center/${tenant.slug}/student-portal`} className="inline-flex items-center justify-center">
            <BrandLogo theme="auto" width={165} height={48} priority />
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden absolute left-4 top-6 p-1.5 rounded-lg text-slate-400"
          >
            <X className="w-5 h-5" />
          </button>
          <span className="inline-flex items-center justify-center px-6 py-1.5 rounded-full bg-[#DCE6FE] text-[#0C1B3A] text-xs font-extrabold">
            بوابة الطالب
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-4 pt-2 space-y-1.5">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`relative flex items-center gap-3.5 px-4 py-3 rounded-xl text-[15px] font-bold w-full text-right transition-all ${
                  active
                    ? 'bg-gradient-to-l from-[#1D56F0] to-[#1657F6] text-white shadow-[0_8px_20px_-4px_rgba(22,87,246,0.45)]'
                    : 'text-[#0C1B3A] dark:text-slate-300 hover:bg-[#F4F7FE] dark:hover:bg-white/5 hover:text-[#1657F6]'
                }`}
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
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>خروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 lg:pr-[290px]">
        <main className="flex-1 p-5 sm:p-7 max-w-[1260px] w-full mx-auto space-y-5">
          {/* Greeting Row + Notification Bell (Matched to 05-Student.png) */}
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
              <h1 className="text-[32px] sm:text-[38px] font-black text-[#0C1B3A] dark:text-white tracking-tight flex items-center gap-2">
                <span>أهلاً يا {firstName}</span>
                <span className="text-[#F59E0B] text-[24px] select-none" aria-hidden="true">✦</span>
              </h1>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('tasks')}
              aria-label="التنبيهات"
              className="relative w-12 h-12 rounded-2xl bg-[#EEF3FE] dark:bg-white/10 text-[#0C1B3A] dark:text-white flex items-center justify-center hover:bg-[#E2EBFE] transition-colors"
            >
              <Bell className="w-5 h-5" />
              <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-[#FF9F43] border-2 border-[#EEF3FE]" />
            </button>
          </div>

          {activeTab === 'overview' && (
            <>
              {/* Deep Royal Blue Atom Resume Banner (Matched to 05-Student.png) */}
              <motion.div
                {...cardMotion(0)}
                className="relative overflow-hidden rounded-[26px] bg-gradient-to-l from-[#0E3FBD] via-[#134FD8] to-[#0A308F] p-7 sm:p-9 text-white min-h-[268px] flex flex-col justify-center shadow-[0_18px_38px_-12px_rgba(14,63,189,0.55)]"
              >
                <motion.img
                  src="/illustrations/student-atom.jpg"
                  alt=""
                  aria-hidden="true"
                  animate={isReduced ? undefined : { scale: [1, 1.025, 1] }}
                  transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
                  className="pointer-events-none select-none hidden md:block absolute left-0 top-0 h-full w-[58%] object-cover object-left mix-blend-lighten opacity-95"
                />
                <div className="hidden md:block absolute inset-0 bg-gradient-to-l from-[#0E3FBD] via-[#0E3FBD]/75 to-transparent pointer-events-none" />

                {/* Subtle play orb over artwork */}
                <Link
                  href={`/center/${tenant.slug}/student-portal/videos`}
                  aria-label="تشغيل الدرس الأخير"
                  className="hidden md:flex absolute left-[24%] top-1/2 -translate-y-1/2 w-16 h-16 rounded-full bg-white/20 backdrop-blur-md border border-white/50 items-center justify-center hover:scale-105 transition-transform shadow-lg z-10"
                >
                  <Play className="w-7 h-7 fill-white text-white mr-0.5" />
                </Link>

                <div className="relative z-10 max-w-[420px] space-y-4">
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/15 border border-white/30 text-white text-xs font-bold backdrop-blur-sm">
                    <Play className="w-3 h-3 fill-white" />
                    <span>كمّل من آخر مرة</span>
                  </span>

                  <h2 className="text-[28px] sm:text-[36px] font-black leading-tight">
                    {latestMaterial?.title || enrollments[0]?.subject?.nameAr || 'ابدأ رحلة دروسك اليوم'}
                  </h2>

                  <div className="flex items-center gap-3">
                    <span className="text-sm font-black tabular-nums">{overallProgress} %</span>
                    <div className="h-2.5 flex-1 rounded-full bg-white/25 overflow-hidden">
                      <motion.div
                        initial={isReduced ? { width: `${overallProgress}%` } : { width: 0 }}
                        animate={{ width: `${overallProgress}%` }}
                        transition={{ duration: 0.7, delay: 0.15 }}
                        className="h-full rounded-full bg-gradient-to-l from-[#38BDF8] to-[#22D3EE]"
                      />
                    </div>
                  </div>

                  <div className="pt-1">
                    <Link
                      href={`/center/${tenant.slug}/student-portal/videos`}
                      className="inline-flex items-center gap-2.5 px-7 py-3 rounded-full bg-white hover:bg-[#F4F7FE] text-[#0C1B3A] text-[16px] font-black shadow-[0_8px_18px_-4px_rgba(12,27,58,0.28)] transition-all"
                    >
                      <span>متابعة الدرس</span>
                      <ArrowLeft className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              </motion.div>

              {/* Bottom 2-Column Row: Today's Tasks (Right) + Progress Ring (Left) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Right: Today's Tasks */}
                <motion.div
                  {...cardMotion(0.08)}
                  className="lg:col-span-8 bg-white dark:bg-[#0B132B] rounded-[24px] border border-[#E6ECF5] dark:border-[#1C2541] p-6 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] space-y-4"
                >
                  <h2 className="text-[22px] font-black text-[#0C1B3A] dark:text-white flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-xl bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center">
                      <ClipboardCheck className="w-5 h-5" />
                    </span>
                    <span>مهام اليوم</span>
                    <span className="text-[#F59E0B] text-[18px]" aria-hidden="true">✦</span>
                  </h2>

                  <div className="space-y-3">
                    {todayTasks.length === 0 ? (
                      <p className="py-8 text-center text-sm text-[#53627C]">
                        لا توجد مهام أو امتحانات معلقة اليوم. استمر في التقدّم!
                      </p>
                    ) : (
                      todayTasks.map((task) => {
                        const toneStyle =
                          task.tone === 'green'
                            ? 'bg-[#E3F9EE] text-[#0E9F6E]'
                            : task.tone === 'amber'
                            ? 'bg-[#FFF0E0] text-[#B45309]'
                            : 'bg-[#EEF2FE] text-[#4F46E5]';
                        return (
                          <button
                            key={task.id}
                            type="button"
                            onClick={() =>
                              setCheckedTasks((prev) => ({ ...prev, [task.id]: !task.done }))
                            }
                            className="w-full text-right rounded-2xl border border-[#E6ECF5] dark:border-[#1C2541] bg-white dark:bg-white/5 hover:border-[#1657F6]/40 px-4 py-3.5 flex items-center justify-between gap-3 transition-all"
                          >
                            <div className="flex items-center gap-3.5 min-w-0">
                              <span
                                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                                  task.tone === 'green'
                                    ? 'bg-[#E8F4FE] text-[#1657F6]'
                                    : task.tone === 'amber'
                                    ? 'bg-[#FFF3E6] text-[#F59E0B]'
                                    : 'bg-[#F2EEFE] text-[#6D4AFF]'
                                }`}
                              >
                                {task.tone === 'green' ? (
                                  <Atom className="w-5 h-5" />
                                ) : task.tone === 'amber' ? (
                                  <Calculator className="w-5 h-5" />
                                ) : (
                                  <Sparkles className="w-5 h-5" />
                                )}
                              </span>
                              <div className="min-w-0">
                                <p className="text-[16px] font-black text-[#0C1B3A] dark:text-white truncate">
                                  {task.title}
                                </p>
                                <p className="text-xs font-medium text-[#53627C] dark:text-slate-400">
                                  {task.subject}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <span className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${toneStyle}`}>
                                <Calendar className="w-3.5 h-3.5" />
                                <span>{task.due}</span>
                              </span>
                              <span
                                className={`w-7 h-7 rounded-lg flex items-center justify-center border transition-colors ${
                                  task.done
                                    ? 'bg-[#12C481] border-[#12C481] text-white'
                                    : 'bg-white border-[#CBD5E1] text-transparent'
                                }`}
                              >
                                <Check className="w-4 h-4" strokeWidth={3} />
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </motion.div>

                {/* Left: My Progress Ring & Achievement Badge */}
                <motion.div
                  {...cardMotion(0.12)}
                  className="lg:col-span-4 bg-white dark:bg-[#0B132B] rounded-[24px] border border-[#E6ECF5] dark:border-[#1C2541] p-6 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] flex flex-col justify-between gap-4"
                >
                  <h2 className="text-[22px] font-black text-[#0C1B3A] dark:text-white flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-[#12C481]" />
                    <span>تقدّمي</span>
                  </h2>

                  <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center justify-between gap-4">
                    <div className="flex flex-col items-center text-center gap-2">
                      <span className="w-16 h-16 rounded-full bg-gradient-to-b from-[#34D399] to-[#059669] text-white flex items-center justify-center shadow-[0_10px_24px_-6px_rgba(16,185,129,0.5)]">
                        <Award className="w-8 h-8" />
                      </span>
                      <p className="text-[16px] font-black text-[#0C1B3A] dark:text-white">
                        {overallProgress >= 80 ? 'إنجاز رائع !' : 'استمر يا بطل !'}
                      </p>
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#E3F9EE] text-[#0E9F6E] text-xs font-extrabold tabular-nums">
                        <Check className="w-3.5 h-3.5" strokeWidth={3} />
                        <span>أكملت {presentCount} حصة</span>
                      </span>
                    </div>

                    <ProgressRing percent={overallProgress} />
                  </div>
                </motion.div>
              </div>
            </>
          )}

          {/* Preserved Tabs: Timetable, Videos, Tasks, Grades, Materials, Finance */}
          {activeTab === 'timetable' && (
            <section className="space-y-4">
              <h2 className="text-xl font-black">جدول الحصص المقيد بها ({enrollments.length})</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {enrollments.length === 0 ? (
                  <p className="bg-white rounded-2xl border border-[#E6ECF5] p-6 text-sm text-[#53627C]">لم يتم قيد الطالب في أي مجموعات حالياً.</p>
                ) : (
                  enrollments.map((enr) => (
                    <div key={enr.id} className="bg-white rounded-2xl border border-[#E6ECF5] p-5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-bold text-base">{enr.subject?.nameAr || enr.group.nameAr}</h3>
                        <Badge variant="outline" className="text-[11px]">{GROUP_PRICING_LABELS[enr.group.pricingModel]}</Badge>
                      </div>
                      <p className="text-xs font-bold text-[#1657F6]">{enr.teacher?.fullName || enr.group.teacherName}</p>
                      {weeklySlots(enr.group).map((slot) => (
                        <div key={slot.id} className="flex items-center gap-2 text-xs text-[#53627C]">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{DAY_NAMES[slot.scheduleDay]} ({slot.startTime} - {slot.endTime})</span>
                        </div>
                      ))}
                    </div>
                  ))
                )}
              </div>
            </section>
          )}

          {activeTab === 'videos' && (
            <div className="bg-white rounded-3xl border border-[#E6ECF5] p-8 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-xl font-black">منصة الفيديوهات والمحاضرات المسجلة</h2>
                <p className="text-sm text-[#53627C]">فعّل أكواد المشاهدة وتابع شروحات المعلمين المعتمدة.</p>
              </div>
              <Link href={`/center/${tenant.slug}/student-portal/videos`}>
                <Button variant="cyan" className="font-bold gap-2">
                  <Video className="w-4 h-4" />
                  <span>فتح مكتبة الفيديوهات</span>
                </Button>
              </Link>
            </div>
          )}

          {(activeTab === 'tasks' || activeTab === 'grades') && (
            <section className="space-y-4">
              <h2 className="text-xl font-black">الامتحانات والنتائج ({exams.length})</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {exams.length === 0 ? (
                  <p className="bg-white rounded-2xl border border-[#E6ECF5] p-6 text-sm text-[#53627C]">لا توجد امتحانات منشورة حالياً.</p>
                ) : (
                  exams.map((ex) => {
                    const sub = submissions.find((s) => s.examId === ex.id);
                    return (
                      <div key={ex.id} className="bg-white rounded-2xl border border-[#E6ECF5] p-5 flex items-center justify-between gap-3">
                        <div>
                          <h3 className="font-bold text-sm">{ex.title}</h3>
                          <p className="text-xs text-[#53627C] mt-0.5">الدرجة: {ex.totalMarks} · المدة: {ex.durationMinutes} دقيقة</p>
                        </div>
                        {sub ? (
                          <Badge variant="success" className="font-mono">{sub.totalScore} / {ex.totalMarks}</Badge>
                        ) : (
                          <Link href={`/center/${tenant.slug}/exams/${ex.id}/run`}>
                            <Button size="sm" variant="cyan" className="text-xs font-bold">بدء الامتحان</Button>
                          </Link>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          )}

          {activeTab === 'lessons' && (
            <section className="space-y-4">
              <h2 className="text-xl font-black">المذكرات والملازم الدراسية ({materials.length})</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {materials.length === 0 ? (
                  <p className="bg-white rounded-2xl border border-[#E6ECF5] p-6 text-sm text-[#53627C]">لا توجد مذكرات مرفوعة حالياً.</p>
                ) : (
                  materials.map((mat) => (
                    <div key={mat.id} className="bg-white rounded-2xl border border-[#E6ECF5] p-4 space-y-2">
                      <Badge variant="outline" className="text-[10px]">{mat.unitName} · {mat.lessonName}</Badge>
                      <h3 className="text-sm font-bold">{mat.title}</h3>
                      {mat.googleDriveWebViewLink && (
                        <a href={mat.googleDriveWebViewLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1657F6] hover:underline">
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>فتح المذكرة</span>
                        </a>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>
          )}

          {activeTab === 'finance' && (
            <section className="bg-white rounded-2xl border border-[#E6ECF5] overflow-hidden">
              {invoices.length === 0 ? (
                <p className="p-8 text-center text-sm text-[#53627C]">لا توجد فواتير مسجلة حالياً.</p>
              ) : (
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#EEF2F7] bg-[#EEF2FB] font-bold">
                      <th className="p-3">الفترة</th>
                      <th className="p-3">المبلغ الصافي</th>
                      <th className="p-3">المدفوع</th>
                      <th className="p-3">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F7]">
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="p-3 font-mono font-bold">{inv.billingMonth}/{inv.billingYear}</td>
                        <td className="p-3 font-mono">{inv.netAmount} ج.م</td>
                        <td className="p-3 font-mono text-emerald-600">{inv.paidAmount} ج.م</td>
                        <td className="p-3">
                          <Badge variant={inv.status === 'paid' ? 'success' : 'outline'} className="text-[10px]">
                            {inv.status === 'paid' ? 'مسددة' : inv.status === 'partially_paid' ? 'مسددة جزئياً' : 'مستحقة'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

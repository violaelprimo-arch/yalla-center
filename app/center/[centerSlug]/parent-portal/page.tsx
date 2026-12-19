'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Users,
  Calendar,
  Clock,
  Wallet,
  Bell,
  LayoutGrid,
  BarChart3,
  CreditCard,
  Backpack,
  ChevronRight,
  ChevronLeft,
  Menu,
  X,
  LogOut,
} from 'lucide-react';
import { useTenant } from '@/components/layout/tenant-provider';
import { BrandLogo } from '@/components/brand/brand-logo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { SkeletonKpiGrid } from '@/components/ui/skeleton';
import { getDataProvider } from '@/lib/dal/factory';
import { useMotionTheme } from '@/lib/motion/context';
import { signOutFirebaseStaff } from '@/lib/firebase/client';
import type {
  User,
  StudentEnrollmentDetail,
  StudentAttendanceDetail,
  Invoice,
  ExamSubmission,
  NotificationLog,
} from '@/lib/dal/types';

const WEEKDAYS_AR = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const MONTHS_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export default function ParentPortalPage() {
  const { tenant, currentUser, currentRole, masterData } = useTenant();
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;
  const token = masterData.auth.idToken;
  const dal = useMemo(() => getDataProvider(token || undefined), [token]);

  const [loading, setLoading] = useState(true);
  const [children, setChildren] = useState<User[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'summary' | 'attendance' | 'results' | 'payments' | 'notifications'>('summary');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [enrollments, setEnrollments] = useState<StudentEnrollmentDetail[]>([]);
  const [attendance, setAttendance] = useState<StudentAttendanceDetail[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [submissions, setSubmissions] = useState<ExamSubmission[]>([]);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);
  const [calMonth, setCalMonth] = useState<number>(0); // 0 = Jan

  useEffect(() => {
    setCalMonth(new Date().getMonth());
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'test' && !token) {
      if (!masterData.auth.loading) setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);

    dal.getUsers(tenant.id, { role: 'STUDENT' })
      .then((allStudents) => {
        if (!active) return;
        const linked = allStudents.filter(
          (st) =>
            (currentUser.phone && st.guardianPhone === currentUser.phone) ||
            (currentUser.email && st.email?.toLowerCase() === currentUser.email.toLowerCase()) ||
            st.id === currentUser.id
        );
        // Never show an unrelated default student if no verified link exists (except explicit admin preview)
        const list =
          linked.length > 0
            ? linked
            : ['PLATFORM_OWNER', 'CENTER_ADMIN'].includes(currentRole)
            ? allStudents
            : [];
        setChildren(list);
        if (list.length > 0) {
          setSelectedChildId((prev) => (list.some((c) => c.id === prev) ? prev : list[0].id));
        } else {
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [dal, tenant.id, token, masterData.auth.loading, currentUser.id, currentUser.phone, currentUser.email, currentRole]);

  const activeChild = children.find((c) => c.id === selectedChildId) || null;

  // Cancel stale child requests immediately when switching child
  useEffect(() => {
    if (!activeChild) return;
    let active = true;
    setEnrollments([]);
    setAttendance([]);
    setInvoices([]);
    setSubmissions([]);

    Promise.all([
      dal.getStudentEnrollmentDetails(tenant.id, activeChild.id).catch(() => []),
      dal.getStudentAttendanceHistory(tenant.id, activeChild.id).catch(() => []),
      dal.getInvoices(tenant.id, { studentId: activeChild.id }).catch(() => []),
      dal.getNotifications ? dal.getNotifications(tenant.id, 10).catch(() => []) : Promise.resolve([]),
    ])
      .then(async ([enr, att, inv, notifs]) => {
        if (!active) return;
        setEnrollments(enr);
        setAttendance(att);
        setInvoices(inv);
        setNotifications(notifs);

        const groupIds = [...new Set(enr.map((e) => e.groupId))];
        if (groupIds.length > 0) {
          const subs = await Promise.all(
            groupIds.map((gid) => dal.getStudentExamSubmissions(tenant.id, gid, activeChild.id).catch(() => []))
          );
          if (active) setSubmissions(subs.flat());
        }
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [dal, tenant.id, activeChild]);

  const handleSignOut = async () => {
    await signOutFirebaseStaff();
    window.location.href = '/login';
  };

  const latestAttendance = attendance[0] || null;
  const nextUnpaidInvoice = invoices.find((inv) => inv.status !== 'paid') || null;
  const nextDueAmount = nextUnpaidInvoice
    ? Math.max(0, Number(nextUnpaidInvoice.netAmount) - Number(nextUnpaidInvoice.paidAmount))
    : Number(activeChild?.balanceDue || 0);

  // Build simple calendar days for current month mapped to attendance records
  const calendarDays = useMemo(() => {
    const year = new Date().getFullYear();
    const daysInMonth = new Date(year, calMonth + 1, 0).getDate();
    const attByDay = new Map<number, 'present' | 'absent'>();
    attendance.forEach((row) => {
      const dt = new Date(row.session.sessionDate);
      if (dt.getMonth() === calMonth) {
        attByDay.set(dt.getDate(), row.status === 'absent' ? 'absent' : 'present');
      }
    });
    return Array.from({ length: daysInMonth }, (_, i) => ({
      day: i + 1,
      status: attByDay.get(i + 1) ?? 'none',
    }));
  }, [calMonth, attendance]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F7FE] p-8" dir="rtl">
        <SkeletonKpiGrid count={3} />
      </div>
    );
  }

  if (!activeChild) {
    return (
      <div className="min-h-screen bg-[#F4F7FE] flex items-center justify-center p-6" dir="rtl">
        <div className="bg-white p-8 rounded-3xl border border-[#E6ECF5] text-center space-y-4 max-w-xl mx-auto shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-[#FFF3E6] text-[#F59E0B] flex items-center justify-center mx-auto">
            <Users className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-black text-[#0C1B3A]">بوابة ولي الأمر — {tenant.nameAr}</h1>
          <p className="text-sm text-[#53627C] leading-relaxed">
            لا يوجد طلاب مرتبطون برقم هاتف أو حساب ولي الأمر هذا داخل {tenant.nameAr} حتى الآن. تواصل مع إدارة السنتر لربط ملفات أبنائك ببياناتك.
          </p>
          <div className="pt-2">
            <Link href="/login">
              <Button variant="outline" size="sm" className="font-bold">تبديل الحساب / تسجيل الدخول</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const sidebarItems = [
    { id: 'summary', label: 'ملخص المتابعة', icon: LayoutGrid },
    { id: 'attendance', label: 'الحضور والغياب', icon: Calendar },
    { id: 'results', label: 'النتائج', icon: BarChart3 },
    { id: 'payments', label: 'المدفوعات', icon: CreditCard },
    { id: 'notifications', label: 'الإشعارات', icon: Bell, dot: notifications.length > 0 },
  ] as const;

  const firstName = activeChild.fullName.split(' ')[0] || activeChild.fullName;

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

      {/* White Right Sidebar (~20% width matching 06-Parent.png) */}
      <aside
        className={`h-screen fixed right-0 top-0 z-50 w-[290px] flex flex-col bg-white dark:bg-[#0B132B] border-l border-[#E6ECF5] dark:border-[#1C2541] shadow-[0_0_24px_rgba(12,27,58,0.04)] transition-transform duration-300 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="pt-6 pb-4 px-6 flex flex-col items-center gap-4 relative">
          <Link href={`/center/${tenant.slug}/parent-portal`} className="inline-flex items-center justify-center">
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
            بوابة ولي الأمر
          </h2>
        </div>

        <nav className="flex-1 overflow-y-auto px-4 space-y-1.5">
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
                    ? 'bg-[#DCE6FE] dark:bg-white/10 text-[#1657F6] dark:text-cyan-300'
                    : 'text-[#0C1B3A] dark:text-slate-300 hover:bg-[#F4F7FE] dark:hover:bg-white/5 hover:text-[#1657F6]'
                }`}
              >
                <span className="relative">
                  <Icon className="w-5 h-5 shrink-0" />
                  {'dot' in item && item.dot && (
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#FF9F43]" />
                  )}
                </span>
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
          {/* Header Row with Child Switcher Pills & Backpack Icons (Matched to 06-Parent.png) */}
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-xl bg-white border border-[#E6ECF5]"
                aria-label="القائمة"
              >
                <Menu className="w-5 h-5" />
              </button>
              <h1 className="text-[32px] sm:text-[38px] font-black text-[#0C1B3A] dark:text-white tracking-tight">
                متابعة الأبناء
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {children.map((child, idx) => {
                const isSelected = child.id === activeChild.id;
                const childFirst = child.fullName.split(' ')[0] || child.fullName;
                const packColor = idx % 2 === 0 ? 'bg-[#3B82F6]/20 text-white' : 'bg-[#EDE9FE] text-[#7C3AED]';
                return (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => setSelectedChildId(child.id)}
                    className={`inline-flex items-center gap-3 px-6 py-2.5 rounded-full text-[16px] font-black transition-all ${
                      isSelected
                        ? 'bg-gradient-to-l from-[#1D56F0] to-[#1657F6] text-white shadow-[0_8px_20px_-6px_rgba(22,87,246,0.5)]'
                        : 'bg-white dark:bg-[#0B132B] border border-[#D4E0FC] dark:border-[#1C2541] text-[#0C1B3A] dark:text-white hover:border-[#1657F6]/40'
                    }`}
                  >
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                        isSelected ? 'bg-white/20 text-white' : packColor
                      }`}
                    >
                      <Backpack className="w-5 h-5" />
                    </span>
                    <span>{childFirst}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {activeTab === 'summary' && (
            <>
              {/* Soft Lavender-Blue Latest Attendance Banner (Matched to 06-Parent.png) */}
              <motion.div
                {...cardMotion(0)}
                className="relative overflow-hidden rounded-[26px] bg-gradient-to-l from-[#E2E8FD] via-[#D8E1FB] to-[#E6ECFE] dark:from-indigo-950/50 dark:to-slate-900 p-7 sm:p-9 min-h-[212px] flex flex-col justify-center border border-[#D4DFFB] dark:border-indigo-900/40"
              >
                <motion.img
                  src="/illustrations/parent-calendar-clock.jpg"
                  alt=""
                  aria-hidden="true"
                  animate={isReduced ? undefined : { y: [0, -5, 0] }}
                  transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
                  className="pointer-events-none select-none hidden md:block absolute left-0 top-0 h-full w-[44%] object-cover object-left mix-blend-multiply dark:mix-blend-normal opacity-95"
                />

                <div className="relative z-10 max-w-[520px] space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="text-[#12C481] text-[22px] select-none" aria-hidden="true">✦</span>
                    <h2 className="text-[28px] sm:text-[34px] font-black text-[#0C1B3A] dark:text-white leading-tight">
                      {latestAttendance
                        ? `${latestAttendance.status === 'absent' ? 'تغيّب' : 'حضر'} ${firstName} حصة ${latestAttendance.group?.nameAr || latestAttendance.subject?.nameAr || 'اليوم'}`
                        : `متابعة حضور ${firstName} اليوم`}
                    </h2>
                  </div>

                  <span className="inline-flex items-center gap-2.5 px-6 py-2 rounded-full bg-white/85 dark:bg-white/10 border border-[#C7D5FA] text-[#0C1B3A] dark:text-white text-[16px] font-extrabold shadow-sm">
                    <Calendar className="w-5 h-5 text-[#1657F6]" />
                    <span dir="ltr">
                      {latestAttendance?.scannedAt
                        ? latestAttendance.scannedAt.slice(0, 16).replace('T', ' • ')
                        : enrollments[0]
                        ? 'بانتظار تسجيل حضور اليوم'
                        : 'لا توجد حصص مسجلة بعد'}
                    </span>
                  </span>
                </div>
              </motion.div>

              {/* Middle 2-Column Grid: Attendance Calendar (Right) + Exam Results Bars (Left) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Right: Monthly Attendance Calendar */}
                <motion.div
                  {...cardMotion(0.08)}
                  className="lg:col-span-7 bg-white dark:bg-[#0B132B] rounded-[24px] border border-[#E6ECF5] dark:border-[#1C2541] p-6 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[20px] font-black text-[#0C1B3A] dark:text-white flex items-center gap-2.5">
                      <span className="w-9 h-9 rounded-xl bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center">
                        <Calendar className="w-5 h-5" />
                      </span>
                      <span>الحضور والغياب</span>
                    </h2>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCalMonth((m) => (m === 0 ? 11 : m - 1))}
                        aria-label="الشهر السابق"
                        className="w-8 h-8 rounded-lg bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center hover:bg-[#DCE6FE]"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      <span className="text-[15px] font-black text-[#0C1B3A] dark:text-white min-w-[70px] text-center">
                        {MONTHS_AR[calMonth]}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCalMonth((m) => (m === 11 ? 0 : m + 1))}
                        aria-label="الشهر التالي"
                        className="w-8 h-8 rounded-lg bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center hover:bg-[#DCE6FE]"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                    <div className="sm:col-span-9 space-y-2">
                      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-[#53627C]">
                        {WEEKDAYS_AR.map((day) => (
                          <span key={day}>{day}</span>
                        ))}
                      </div>
                      <div className="grid grid-cols-7 gap-y-2.5 gap-x-1 text-center">
                        {calendarDays.map((d) => (
                          <div key={d.day} className="flex flex-col items-center gap-1">
                            <span className="text-[12px] font-bold text-[#0C1B3A] dark:text-slate-200 tabular-nums">
                              {d.day}
                            </span>
                            <span
                              className={`w-2 h-2 rounded-full ${
                                d.status === 'present'
                                  ? 'bg-[#12C481]'
                                  : d.status === 'absent'
                                  ? 'bg-[#F59E0B]'
                                  : 'bg-[#E2E8F0] dark:bg-slate-700'
                              }`}
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="sm:col-span-3 space-y-2.5 text-xs font-bold text-[#2B3B59] dark:text-slate-300 pt-2">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#12C481]" />
                        <span>حضور</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" />
                        <span>غياب</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#CBD5E1]" />
                        <span>لا توجد حصة</span>
                      </div>
                    </div>
                  </div>
                </motion.div>

                {/* Left: Exam Results Horizontal Bars */}
                <motion.div
                  {...cardMotion(0.12)}
                  className="lg:col-span-5 bg-white dark:bg-[#0B132B] rounded-[24px] border border-[#E6ECF5] dark:border-[#1C2541] p-6 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] space-y-5"
                >
                  <h2 className="text-[20px] font-black text-[#0C1B3A] dark:text-white flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-xl bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center">
                      <BarChart3 className="w-5 h-5" />
                    </span>
                    <span>نتائج الامتحانات</span>
                  </h2>

                  {submissions.length === 0 ? (
                    <p className="py-10 text-center text-sm text-[#53627C]">
                      لا توجد نتائج امتحانات مسجلة لهذا الطالب بعد.
                    </p>
                  ) : (
                    <div className="space-y-5">
                      {submissions.slice(0, 4).map((sub, idx) => {
                        const pct = Math.min(100, Math.max(0, Math.round(typeof sub.percentage === 'number' ? sub.percentage : sub.totalScore)));
                        return (
                          <div key={sub.id || idx} className="grid grid-cols-12 items-center gap-3">
                            <span className="col-span-4 text-[14px] font-extrabold text-[#0C1B3A] dark:text-white truncate">
                              {sub.examId}
                            </span>
                            <div className="col-span-6 h-4 rounded-full bg-[#E8EEFE] dark:bg-white/10 overflow-hidden">
                              <motion.div
                                initial={isReduced ? { width: `${pct}%` } : { width: 0 }}
                                animate={{ width: `${pct}%` }}
                                transition={{ duration: 0.65, delay: 0.1 + idx * 0.08 }}
                                className="h-full rounded-full bg-gradient-to-l from-[#1D56F0] to-[#2563EB]"
                              />
                            </div>
                            <span className="col-span-2 text-left text-[15px] font-black text-[#0C1B3A] dark:text-white tabular-nums">
                              {pct}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </motion.div>
              </div>

              {/* Bottom Full-Width Next Installment Bar (Matched to 06-Parent.png) */}
              <motion.div
                {...cardMotion(0.16)}
                className="rounded-[22px] bg-[#EEF3FE] dark:bg-white/5 border border-[#DCE6FD] dark:border-[#1C2541] px-6 py-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex flex-wrap items-center gap-4">
                  <span className="w-10 h-10 rounded-xl bg-[#DCE6FE] text-[#1657F6] flex items-center justify-center">
                    <CreditCard className="w-5 h-5" />
                  </span>
                  <span className="text-[20px] font-black text-[#0C1B3A] dark:text-white">
                    القسط القادم
                  </span>
                  <span className="inline-flex items-center px-5 py-1.5 rounded-full bg-[#D8F8E9] text-[#0C1B3A] text-[20px] font-black tabular-nums">
                    {nextDueAmount.toLocaleString('en-US')} جنيه
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('payments')}
                  className="inline-flex items-center gap-2 px-7 py-2.5 rounded-xl bg-gradient-to-l from-[#1D56F0] to-[#1657F6] hover:from-[#1649D6] hover:to-[#0F46D4] text-white text-[14px] font-bold shadow-[0_8px_18px_-4px_rgba(22,87,246,0.45)] transition-all"
                >
                  <span>عرض التفاصيل</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </motion.div>
            </>
          )}

          {/* Preserved Tabs */}
          {activeTab === 'attendance' && (
            <section className="bg-white rounded-2xl border border-[#E6ECF5] overflow-hidden">
              {attendance.length === 0 ? (
                <p className="p-8 text-center text-sm text-[#53627C]">لا توجد سجلات حضور مسجلة بعد.</p>
              ) : (
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#EEF2F7] bg-[#EEF2FB] font-bold">
                      <th className="p-3">التاريخ</th>
                      <th className="p-3">المجموعة</th>
                      <th className="p-3">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F7]">
                    {attendance.map((row) => (
                      <tr key={row.id}>
                        <td className="p-3 font-mono font-semibold">{row.session.sessionDate}</td>
                        <td className="p-3 font-bold">{row.group?.nameAr || 'حصة'}</td>
                        <td className="p-3">
                          <Badge variant={row.status === 'present' ? 'success' : 'outline'} className="text-[10px]">
                            {row.status === 'present' ? 'حاضر' : row.status === 'late' ? 'متأخر' : 'غائب'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {activeTab === 'results' && (
            <section className="bg-white rounded-2xl border border-[#E6ECF5] overflow-hidden">
              {submissions.length === 0 ? (
                <p className="p-8 text-center text-sm text-[#53627C]">لا توجد درجات مسجلة بعد.</p>
              ) : (
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#EEF2F7] bg-[#EEF2FB] font-bold">
                      <th className="p-3">الامتحان</th>
                      <th className="p-3">الدرجة</th>
                      <th className="p-3">التاريخ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF2F7]">
                    {submissions.map((g) => (
                      <tr key={g.id}>
                        <td className="p-3 font-bold">{g.examId}</td>
                        <td className="p-3 font-mono font-black text-[#1657F6]">{g.totalScore}</td>
                        <td className="p-3 font-mono text-[#53627C]">{(g.submittedAt || '').slice(0, 10)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {activeTab === 'payments' && (
            <section className="bg-white rounded-2xl border border-[#E6ECF5] overflow-hidden">
              {invoices.length === 0 ? (
                <p className="p-8 text-center text-sm text-[#53627C]">لا توجد فواتير مسجلة لهذا الطالب حالياً.</p>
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

          {activeTab === 'notifications' && (
            <section className="bg-white rounded-2xl border border-[#E6ECF5] p-5 space-y-3">
              <h2 className="text-base font-black">أحدث الإشعارات ({notifications.length})</h2>
              {notifications.length === 0 ? (
                <p className="text-sm text-[#53627C] py-6 text-center">لا توجد إشعارات مرسلة حالياً.</p>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className="p-3.5 rounded-xl border border-[#E6ECF5] bg-[#F8FAFF] flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold">{n.templateName}</p>
                      <p className="text-[#53627C]">{n.recipientPhone}</p>
                    </div>
                    <Badge variant={n.status === 'delivered' ? 'success' : 'outline'} className="text-[10px]">{n.status}</Badge>
                  </div>
                ))
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

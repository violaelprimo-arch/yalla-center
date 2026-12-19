'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  MapPin,
  ChevronDown,
  Search,
  QrCode,
  Calendar,
  Bell,
  Users,
  Coins,
  AlertTriangle,
  ChevronLeft,
  CheckCircle2,
  ScanLine,
  Building2,
} from 'lucide-react';
import { useTenant } from '@/components/layout/tenant-provider';
import { cairoClock, receptionSessionState } from '@/lib/attendance/reception';
import { getDataProvider } from '@/lib/dal/factory';
import type { Session, Payment, User } from '@/lib/dal/types';
import { clockLabel } from '@/lib/timetable/group-schedule';
import { useMotionTheme } from '@/lib/motion/context';

function AttendanceRing({ percentage }: { percentage: number }) {
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;
  const clamped = Math.max(0, Math.min(100, Math.round(percentage)));
  const r = 28;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);

  return (
    <div className="relative w-[70px] h-[70px] shrink-0 flex items-center justify-center">
      <svg width="70" height="70" viewBox="0 0 70 70" className="-rotate-90">
        <circle cx="35" cy="35" r={r} fill="none" stroke="#C8F2DF" strokeWidth="6.5" />
        <motion.circle
          cx="35"
          cy="35"
          r={r}
          fill="none"
          stroke="#12C481"
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeDasharray={circ}
          initial={isReduced ? { strokeDashoffset: offset } : { strokeDashoffset: circ }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
        />
      </svg>
      <span className="absolute text-[15px] font-black text-[#0C1B3A] tabular-nums">
        {clamped}%
      </span>
    </div>
  );
}

export default function CenterDashboardPage() {
  const { tenant, branches, activeBranch, setActiveBranchId, currentUser, groupData, masterData } = useTenant();
  const { groups, classrooms, ready } = groupData;
  const { subjects } = masterData.data;
  const { options } = useMotionTheme();
  const isReduced = options.reducedMotion;

  const [todaySessions, setTodaySessions] = useState<Session[]>([]);
  const [students, setStudents] = useState<User[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [todayAttendanceStats, setTodayAttendanceStats] = useState({ present: 0, enrolled: 0 });
  const [clock, setClock] = useState('');

  // Quick Attendance Scanner Input
  const [scanInput, setScanInput] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<{ type: 'ok' | 'dup' | 'err'; msg: string } | null>(null);

  useEffect(() => {
    setClock(cairoClock());
    const timer = window.setInterval(() => setClock(cairoClock()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const today = clock ? clock.slice(0, 10) : '';

  useEffect(() => {
    if (!ready || !today) return;
    const token = masterData.auth.idToken;
    if (process.env.NODE_ENV !== 'test' && !token) return;
    let active = true;
    const dal = getDataProvider(token || undefined);

    Promise.all([
      dal.getSessions(tenant.id, { date: today }).catch(() => [] as Session[]),
      dal.getUsers(tenant.id, { role: 'STUDENT' }).catch(() => [] as User[]),
      dal.getPayments(tenant.id).catch(() => [] as Payment[]),
    ])
      .then(async ([sessionsList, studentsList, paymentsList]) => {
        if (!active) return;
        const sortedSessions = [...sessionsList].sort((a, b) => a.startTime.localeCompare(b.startTime));
        setTodaySessions(sortedSessions);
        setStudents(studentsList);
        setPayments(paymentsList);

        const subset = sortedSessions.slice(0, 12);
        if (subset.length > 0) {
          const statsResults = await Promise.all(
            subset.map((s) => dal.getSessionAttendanceStats(tenant.id, s.id).catch(() => null))
          );
          if (!active) return;
          let present = 0;
          let enrolled = 0;
          for (const stat of statsResults) {
            if (stat) {
              present += stat.presentCount + (stat.lateCount || 0);
              enrolled += stat.totalEnrolled;
            }
          }
          setTodayAttendanceStats({ present, enrolled });
        } else {
          setTodayAttendanceStats({ present: 0, enrolled: 0 });
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [ready, tenant.id, today, masterData.auth.idToken]);

  const scheduledToday = useMemo(() => {
    return todaySessions.filter((session) => {
      const group = groups.find((g) => g.id === session.groupId && g.isActive);
      if (!group) return false;
      if (activeBranch && (session.branchId ?? group.branchId) !== activeBranch.id) return false;
      return true;
    });
  }, [todaySessions, groups, activeBranch]);

  const attendancePct =
    todayAttendanceStats.enrolled > 0
      ? Math.round((todayAttendanceStats.present / todayAttendanceStats.enrolled) * 100)
      : 0;

  const todayRevenue = useMemo(
    () =>
      payments
        .filter((p) => (p.paidAt || '').slice(0, 10) === today)
        .reduce((sum, p) => sum + (Number(p.amountPaid) || 0), 0),
    [payments, today]
  );

  const overdueStudents = useMemo(
    () => students.filter((s) => Number(s.balanceDue) > 0),
    [students]
  );
  const overdueTotal = useMemo(
    () => overdueStudents.reduce((sum, s) => sum + (Number(s.balanceDue) || 0), 0),
    [overdueStudents]
  );

  // Detect room conflicts in today's schedule
  const roomConflicts = useMemo(() => {
    const conflicts: Array<{ room: string; time: string }> = [];
    for (let i = 0; i < scheduledToday.length; i++) {
      for (let j = i + 1; j < scheduledToday.length; j++) {
        const a = scheduledToday[i];
        const b = scheduledToday[j];
        if (
          a.classroomId &&
          a.classroomId === b.classroomId &&
          a.startTime < b.endTime &&
          b.startTime < a.endTime
        ) {
          const roomName = classrooms.find((c) => c.id === a.classroomId)?.nameAr || a.classroomId;
          conflicts.push({ room: roomName, time: clockLabel(a.startTime) });
        }
      }
    }
    return conflicts;
  }, [scheduledToday, classrooms]);

  const handleQuickAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = scanInput.trim();
    if (!code || scanBusy) return;
    const activeSession = scheduledToday.find((s) => receptionSessionState(s, clock) === 'current') || scheduledToday[0];
    if (!activeSession) {
      setScanFeedback({ type: 'err', msg: 'لا توجد حصة نشطة الآن لتسجيل الحضور.' });
      return;
    }
    setScanBusy(true);
    setScanFeedback(null);
    try {
      const dal = getDataProvider(masterData.auth.idToken || undefined);
      const res = await dal.recordAttendanceScan(tenant.id, activeSession.id, code, currentUser.id, 'manual');
      if (res.isDuplicate) {
        setScanFeedback({
          type: 'dup',
          msg: `تم تسجيل حضور ${res.student?.fullName || code} مسبقاً في هذه الحصة (منع التكرار).`,
        });
      } else {
        setScanFeedback({
          type: 'ok',
          msg: `تم تسجيل حضور ${res.student?.fullName || code} بنجاح.`,
        });
        setTodayAttendanceStats((prev) => ({ ...prev, present: prev.present + 1 }));
      }
      setScanInput('');
    } catch (err) {
      setScanFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'تعذّر تسجيل الحضور. تحقّق من الكود.',
      });
    } finally {
      setScanBusy(false);
    }
  };

  const cardMotion = (delay: number) => ({
    initial: isReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.22, delay, ease: [0.16, 1, 0.3, 1] as const },
  });

  return (
    <div className="space-y-5 max-w-[1260px] mx-auto" dir="rtl">
      {/* Header Row (Matched to 03-Center.png) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[30px] sm:text-[36px] font-black text-[#0C1B3A] dark:text-white tracking-tight leading-tight">
            تشغيل السنتر اليوم
          </h1>
          <svg width="170" height="8" viewBox="0 0 170 8" className="mt-1">
            <path d="M2 5 C45 1, 115 9, 168 3" fill="none" stroke="#C5D5FA" strokeWidth="4" strokeLinecap="round" />
          </svg>
        </div>

        {/* Branch Selector Pill */}
        {branches.length > 0 && (
          <div className="relative inline-flex items-center gap-2 bg-white dark:bg-[#0B132B] border border-[#D4E0FC] dark:border-[#1C2541] rounded-full px-4 py-2 shadow-sm">
            <MapPin className="w-4 h-4 text-[#1657F6] shrink-0" />
            <select
              aria-label="تحديد الفرع"
              value={activeBranch?.id || ''}
              onChange={(e) => setActiveBranchId(e.target.value)}
              className="bg-transparent text-[14px] font-bold text-[#0C1B3A] dark:text-white focus:outline-none cursor-pointer appearance-none pl-5"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id} className="bg-white text-[#0C1B3A]">
                  {b.nameAr}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-[#53627C] absolute left-3 pointer-events-none" />
          </div>
        )}
      </div>

      {/* Royal Blue Attendance Check-in Hero Banner (Matched to 03-Center.png) */}
      <motion.div
        {...cardMotion(0)}
        className="relative overflow-hidden rounded-[24px] bg-gradient-to-l from-[#1657F6] via-[#1D56F0] to-[#2B6BFF] p-6 sm:p-8 text-white shadow-[0_14px_34px_-12px_rgba(22,87,246,0.5)] min-h-[212px] flex flex-col justify-center"
      >
        {/* 3D QR & Student ID Badge Artwork */}
        <motion.img
          src="/illustrations/center-qr-badge.jpg"
          alt=""
          aria-hidden="true"
          animate={isReduced ? undefined : { y: [0, -5, 0] }}
          transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none select-none hidden md:block absolute left-0 top-0 h-full w-[48%] object-cover object-left mix-blend-lighten opacity-95"
        />
        <div className="hidden md:block absolute inset-0 bg-gradient-to-l from-[#1657F6] via-[#1657F6]/75 to-transparent pointer-events-none" />

        <div className="relative z-10 w-full md:w-[54%] space-y-4">
          <div className="flex items-center gap-2.5">
            <ScanLine className="w-7 h-7 text-white" strokeWidth={2.2} />
            <h2 className="text-[28px] sm:text-[32px] font-black leading-none">
              تسجيل الحضور
            </h2>
          </div>

          <form onSubmit={handleQuickAttendance} className="space-y-3">
            <div className="relative">
              <Search className="w-5 h-5 text-[#53627C] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="اكتب كود الطالب أو امسح البطاقة"
                className="w-full h-12 pr-12 pl-4 rounded-full bg-white text-[#0C1B3A] placeholder:text-[#7A879E] text-[15px] font-semibold focus:outline-none focus:ring-4 focus:ring-white/30 shadow-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={scanBusy}
                className="inline-flex items-center justify-center gap-2.5 h-11 px-8 rounded-full bg-gradient-to-b from-[#60A5FA] to-[#2563EB] hover:from-[#4C94F6] hover:to-[#1D4ED8] border border-white/40 text-white text-[15px] font-bold shadow-[0_8px_18px_-4px_rgba(12,27,58,0.28)] transition-all disabled:opacity-60"
              >
                <QrCode className="w-4 h-4" />
                <span>{scanBusy ? 'جارٍ التسجيل...' : 'مسح البطاقة'}</span>
              </button>

              <Link
                href={`/center/${tenant.slug}/reception`}
                className="text-xs font-bold text-white/90 hover:text-white underline underline-offset-4"
              >
                فتح منصة الاستقبال الكاملة
              </Link>
            </div>
          </form>

          {scanFeedback && (
            <p
              role="status"
              className={`text-xs font-bold px-3.5 py-2 rounded-xl inline-flex items-center gap-2 ${
                scanFeedback.type === 'ok'
                  ? 'bg-emerald-500/25 text-white border border-emerald-200/40'
                  : scanFeedback.type === 'dup'
                  ? 'bg-amber-500/30 text-white border border-amber-200/40'
                  : 'bg-rose-500/30 text-white border border-rose-200/40'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{scanFeedback.msg}</span>
            </p>
          )}
        </div>
      </motion.div>

      {/* 3 Soft Pastel KPI Cards Row (Matched to 03-Center.png) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Mint: Today's Attendance */}
        <motion.div
          {...cardMotion(0.05)}
          className="rounded-[20px] bg-[#E9FBF3] dark:bg-emerald-950/40 border border-[#D4F5E5] dark:border-emerald-800/40 p-5 flex items-center justify-between gap-4"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[#0C1B3A] dark:text-emerald-100">
              <Users className="w-5 h-5 text-[#12C481]" />
              <span className="text-[16px] font-bold">حضور اليوم</span>
            </div>
            <p className="text-[28px] sm:text-[32px] font-black text-[#0C1B3A] dark:text-white leading-none tabular-nums">
              {todayAttendanceStats.present}
              <span className="text-[20px] font-bold text-[#64748B]"> / {todayAttendanceStats.enrolled}</span>
            </p>
          </div>
          <AttendanceRing percentage={attendancePct} />
        </motion.div>

        {/* Peach: Today's Collection */}
        <motion.div
          {...cardMotion(0.09)}
          className="rounded-[20px] bg-[#FFF4EC] dark:bg-amber-950/30 border border-[#FCE2CF] dark:border-amber-800/40 p-5 flex flex-col justify-between gap-2"
        >
          <div className="flex items-center gap-2 text-[#0C1B3A] dark:text-amber-100">
            <Coins className="w-5 h-5 text-[#F59E0B]" />
            <span className="text-[16px] font-bold">تحصيل اليوم</span>
          </div>
          <p className="text-[28px] sm:text-[34px] font-black text-[#0C1B3A] dark:text-white leading-none tabular-nums">
            {todayRevenue.toLocaleString('en-US')}
            <span className="text-[15px] font-bold text-[#53627C] mr-1.5">جنيه</span>
          </p>
        </motion.div>

        {/* Lavender: Today's Sessions */}
        <motion.div
          {...cardMotion(0.13)}
          className="rounded-[20px] bg-[#F2F4FE] dark:bg-indigo-950/30 border border-[#E2E7FB] dark:border-indigo-800/40 p-5 flex flex-col justify-between gap-2"
        >
          <div className="flex items-center gap-2 text-[#0C1B3A] dark:text-indigo-100">
            <Calendar className="w-5 h-5 text-[#1657F6]" />
            <span className="text-[16px] font-bold">حصص اليوم</span>
          </div>
          <p className="text-[28px] sm:text-[34px] font-black text-[#0C1B3A] dark:text-white leading-none tabular-nums">
            {scheduledToday.length}
            <span className="text-[15px] font-bold text-[#53627C] mr-1.5">حصة</span>
          </p>
        </motion.div>
      </div>

      {/* Bottom 2-Column Grid: Schedule Table (Right) + Alerts (Left) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Right: Today's Schedule Table */}
        <motion.div
          {...cardMotion(0.17)}
          className="lg:col-span-8 bg-white dark:bg-[#0B132B] rounded-[22px] border border-[#E6ECF5] dark:border-[#1C2541] p-5 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[20px] font-black text-[#0C1B3A] dark:text-white flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-[#EEF3FE] text-[#1657F6] flex items-center justify-center">
                <Calendar className="w-4 h-4" />
              </span>
              <span>جدول الحصص</span>
            </h2>
            <Link
              href={`/center/${tenant.slug}/sessions`}
              className="text-xs font-bold text-[#1657F6] hover:underline"
            >
              عرض الجدول الأسبوعي
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-separate border-spacing-y-1.5">
              <thead>
                <tr className="bg-[#EEF2FB] dark:bg-white/5 text-[#0C1B3A] dark:text-slate-200 text-[13px] font-extrabold">
                  <th className="py-2.5 px-3 rounded-r-xl">الغرفة</th>
                  <th className="py-2.5 px-3">الوقت</th>
                  <th className="py-2.5 px-3">المادة</th>
                  <th className="py-2.5 px-3">المعلم</th>
                  <th className="py-2.5 px-3 rounded-l-xl text-center">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] dark:divide-[#1C2541]">
                {scheduledToday.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-[#53627C]">
                      لا توجد حصص مجدولة لليوم في هذا الفرع.
                    </td>
                  </tr>
                ) : (
                  scheduledToday.slice(0, 6).map((session) => {
                    const group = groups.find((g) => g.id === session.groupId);
                    const room = classrooms.find((c) => c.id === session.classroomId);
                    const subject = subjects.find((s) => s.id === (session.subjectId ?? group?.subjectId));
                    const state = clock ? receptionSessionState(session, clock) : null;

                    return (
                      <tr key={session.id} className="hover:bg-[#F8FAFF] dark:hover:bg-white/5 transition-colors">
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center justify-center min-w-[38px] px-2 py-1 rounded-full bg-[#EEF2FB] text-[#0C1B3A] text-xs font-extrabold">
                            {room?.nameAr || '—'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[13px] font-semibold text-[#0C1B3A] dark:text-slate-200 whitespace-nowrap tabular-nums">
                          {clockLabel(session.startTime)} – {clockLabel(session.endTime)}
                        </td>
                        <td className="py-2.5 px-3 text-[14px] font-bold text-[#0C1B3A] dark:text-white">
                          {subject?.nameAr || group?.nameAr || 'حصة دراسية'}
                        </td>
                        <td className="py-2.5 px-3 text-[13px] font-medium text-[#53627C] dark:text-slate-300">
                          {group?.teacherName || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {state === 'current' ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E3F9EE] text-[#0E9F6E] text-xs font-bold">
                              <span className="w-2 h-2 rounded-full bg-[#12C481]" />
                              جارية الآن
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EEF3FE] text-[#1657F6] text-xs font-bold">
                              مجدولة
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </motion.div>

        {/* Left: Alerts Panel */}
        <motion.div
          {...cardMotion(0.21)}
          className="lg:col-span-4 bg-white dark:bg-[#0B132B] rounded-[22px] border border-[#E6ECF5] dark:border-[#1C2541] p-5 shadow-[0_4px_18px_-6px_rgba(12,27,58,0.06)] space-y-4"
        >
          <h2 className="text-[20px] font-black text-[#0C1B3A] dark:text-white flex items-center gap-2">
            <Bell className="w-5 h-5 text-[#F59E0B]" />
            <span>تنبيهات</span>
          </h2>

          <div className="space-y-3">
            {/* Room Conflicts Alert */}
            <Link
              href={`/center/${tenant.slug}/sessions`}
              className="block rounded-2xl bg-[#FEF1F2] dark:bg-rose-950/30 border border-[#FEE2E2] dark:border-rose-900/40 p-4 hover:border-rose-300 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <h3 className="text-[15px] font-black text-[#B91C1C] dark:text-rose-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>تعارض غرف</span>
                  </h3>
                  <p className="text-[12.5px] font-medium text-[#374151] dark:text-slate-300 leading-relaxed">
                    {roomConflicts.length > 0
                      ? `تعارض في غرفة (${roomConflicts[0].room}) الساعة ${roomConflicts[0].time} بين مجموعتين.`
                      : 'لا توجد تعارضات غرف مسجلة في جدول اليوم.'}
                  </p>
                </div>
                <ChevronLeft className="w-4 h-4 text-[#9CA3AF] mt-1 shrink-0" />
              </div>
            </Link>

            {/* Overdue Fees Alert */}
            <Link
              href={`/center/${tenant.slug}/finance`}
              className="block rounded-2xl bg-[#FFF6EC] dark:bg-amber-950/30 border border-[#FDE6CC] dark:border-amber-900/40 p-4 hover:border-amber-300 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <h3 className="text-[15px] font-black text-[#B45309] dark:text-amber-300 flex items-center gap-1.5">
                    <Coins className="w-4 h-4 shrink-0" />
                    <span>مصاريف متأخرة</span>
                  </h3>
                  <p className="text-[12.5px] font-medium text-[#374151] dark:text-slate-300 leading-relaxed">
                    {overdueStudents.length > 0
                      ? `${overdueStudents.length} طالب لديهم مصاريف متأخرة بإجمالي ${overdueTotal.toLocaleString('en-US')} جنيه.`
                      : 'جميع مصاريف الطلاب المسجلين محصّلة بالكامل.'}
                  </p>
                </div>
                <ChevronLeft className="w-4 h-4 text-[#9CA3AF] mt-1 shrink-0" />
              </div>
            </Link>

            {/* Quick Branch Link */}
            <Link
              href={`/center/${tenant.slug}/branches-list`}
              className="flex items-center justify-between rounded-2xl bg-[#F4F7FE] dark:bg-white/5 border border-[#E6ECF5] dark:border-[#1C2541] p-3.5 text-xs font-bold text-[#0C1B3A] dark:text-slate-200 hover:border-[#1657F6]/40 transition-colors"
            >
              <span className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#1657F6]" />
                <span>إدارة الفروع والقاعات ({branches.length})</span>
              </span>
              <ChevronLeft className="w-4 h-4 text-[#53627C]" />
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  DoorOpen,
  FileDown,
  LayoutGrid,
  List,
  PlusCircle,
  Printer,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import type { TeacherPortalData } from '@/lib/firebase/teacher-service';
import type { WeeklyScheduleRow } from '@/lib/timetable/schedule-view';
import {
  addDaysToIsoDate,
  buildCairoWeekDays,
  detectTimetableConflicts,
  evaluateClassroomAvailability,
  formatArabic12Hour,
  formatArabicDateFull,
  getCairoNowParts,
  getSaturdayWeekStart,
  type TimetableSessionItem,
} from '@/lib/timetable/teacher-timetable';
import { timeToMinutes } from '@/lib/timetable/conflict-detector';

const GRID_START_HOUR = 8; // 8 AM
const GRID_END_HOUR = 23; // 11 PM
const HOUR_HEIGHT_PX = 56;
const HOURS = Array.from({ length: GRID_END_HOUR - GRID_START_HOUR }, (_, idx) => GRID_START_HOUR + idx);

const STATUS_BADGES: Record<string, { label: string; variant: 'default' | 'navy' | 'success' | 'warning' | 'destructive' | 'outline' }> = {
  scheduled: { label: 'مجدولة', variant: 'default' },
  in_progress: { label: 'جارية الآن', variant: 'success' },
  completed: { label: 'مكتملة', variant: 'navy' },
  canceled: { label: 'ملغاة', variant: 'destructive' },
  postponed: { label: 'مؤجلة', variant: 'warning' },
};

const AVAILABILITY_BADGES: Record<string, { label: string; cls: string }> = {
  available: { label: 'متاحة', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
  occupied: { label: 'مشغولة الآن', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30' },
  reserved: { label: 'محجوزة', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  out_of_service: { label: 'خارج الخدمة', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30' },
};

export interface TeacherWeeklyTimetableProps {
  centerName: string;
  portal: TeacherPortalData;
  onWeekChange?: (weekStartIso: string) => void;
  onRequestExtraSession?: (prefill: { groupId?: string; date?: string; startTime?: string }) => void;
}

export function TeacherWeeklyTimetable({
  centerName,
  portal,
  onWeekChange,
  onRequestExtraSession,
}: TeacherWeeklyTimetableProps) {
  const cairoNow = useMemo(() => getCairoNowParts(), []);
  const timetable = portal.timetable;

  const [weekStart, setWeekStart] = useState<string>(() => getSaturdayWeekStart(timetable?.today || cairoNow.date));
  const [viewMode, setViewMode] = useState<'week' | 'day' | 'list'>('week');
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(() => {
    const days = buildCairoWeekDays(getSaturdayWeekStart(timetable?.today || cairoNow.date));
    const idx = days.findIndex((d) => d.date === cairoNow.date);
    return idx >= 0 ? idx : 0;
  });

  const [branchFilter, setBranchFilter] = useState('all');
  const [gradeFilter, setGradeFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedSession, setSelectedSession] = useState<TimetableSessionItem | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Room availability checker state
  const [checkDate, setCheckDate] = useState(() => timetable?.today || cairoNow.date);
  const [checkStart, setCheckStart] = useState('16:00');
  const [checkEnd, setCheckEnd] = useState('18:00');
  const [checkBranchId, setCheckBranchId] = useState('all');

  const weekDays = useMemo(() => buildCairoWeekDays(weekStart), [weekStart]);
  const weekEnd = weekDays[6]?.date ?? addDaysToIsoDate(weekStart, 6);

  const sessions = useMemo(() => timetable?.sessions ?? [], [timetable]);
  const occupancy = useMemo(() => timetable?.roomOccupancy ?? [], [timetable]);
  const classrooms = useMemo(() => timetable?.classrooms ?? [], [timetable]);
  const branches = useMemo(() => timetable?.branches ?? [], [timetable]);

  const filterMeta = useMemo(() => {
    const grades = new Map<string, string>();
    const groups = new Map<string, string>();
    for (const s of sessions) {
      if (s.gradeId) grades.set(s.gradeId, s.gradeName || s.gradeId);
      groups.set(s.groupId, s.groupName);
    }
    return {
      grades: Array.from(grades.entries()).map(([id, name]) => ({ id, name })),
      groups: Array.from(groups.entries()).map(([id, name]) => ({ id, name })),
    };
  }, [sessions]);

  const weekSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (s.date < weekStart || s.date > weekEnd) return false;
      if (branchFilter !== 'all' && s.branchId !== branchFilter) return false;
      if (gradeFilter !== 'all' && s.gradeId !== gradeFilter) return false;
      if (groupFilter !== 'all' && s.groupId !== groupFilter) return false;
      if (statusFilter !== 'all') {
        if (statusFilter === 'inactive') {
          if (s.status !== 'canceled' && s.status !== 'postponed') return false;
        } else if (s.status !== statusFilter) {
          return false;
        }
      }
      return true;
    });
  }, [sessions, weekStart, weekEnd, branchFilter, gradeFilter, groupFilter, statusFilter]);

  const conflictsBySessionId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof detectTimetableConflicts>>();
    for (const s of weekSessions) {
      if (s.status === 'canceled' || s.status === 'postponed') continue;
      const list = detectTimetableConflicts({
        candidate: {
          id: s.id,
          groupId: s.groupId,
          branchId: s.branchId,
          classroomId: s.classroomId,
          date: s.date,
          startTime: s.startTime,
          endTime: s.endTime,
        },
        ownSessions: sessions,
        roomOccupancy: occupancy,
        classrooms,
      });
      if (list.length > 0) map.set(s.id, list);
    }
    return map;
  }, [weekSessions, sessions, occupancy, classrooms]);

  const roomAvailability = useMemo(() => {
    return evaluateClassroomAvailability({
      classrooms,
      occupancy,
      date: checkDate,
      startTime: checkStart,
      endTime: checkEnd,
      branchId: checkBranchId === 'all' ? undefined : checkBranchId,
    });
  }, [classrooms, occupancy, checkDate, checkStart, checkEnd, checkBranchId]);

  const dayAnchor = weekDays[selectedDayIndex] ?? weekDays[0];
  const daySessions = useMemo(
    () =>
      weekSessions
        .filter((s) => s.date === dayAnchor.date)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [weekSessions, dayAnchor.date]
  );

  function shiftWeek(offsetDays: number) {
    const nextStart = addDaysToIsoDate(weekStart, offsetDays);
    setWeekStart(nextStart);
    onWeekChange?.(nextStart);
  }

  function jumpToCurrentWeek() {
    const currentStart = getSaturdayWeekStart(cairoNow.date);
    setWeekStart(currentStart);
    const days = buildCairoWeekDays(currentStart);
    const idx = days.findIndex((d) => d.date === cairoNow.date);
    setSelectedDayIndex(idx >= 0 ? idx : 0);
    onWeekChange?.(currentStart);
  }

  async function handleExportPdf() {
    setExportingPdf(true);
    try {
      const { downloadSchedulePdf } = await import('@/lib/timetable/export');
      const rows: WeeklyScheduleRow[] = weekSessions.map((s) => {
        const [y, m, d] = s.date.split('-').map(Number);
        const dayNum = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
        return {
          id: s.id,
          groupId: s.groupId,
          branchId: s.branchId,
          day: dayNum,
          start: s.startTime,
          end: s.endTime,
          group: s.groupName,
          teacher: portal.teacher.fullName,
          room: s.classroomName || 'غير محددة',
          branch: s.branchName || centerName,
          subject: s.subjectName || '',
        };
      });
      await downloadSchedulePdf(rows, centerName, `الأسبوع ${weekStart} - ${weekEnd}`);
    } finally {
      setExportingPdf(false);
    }
  }

  const nowIndicatorTop =
    cairoNow.minutes >= GRID_START_HOUR * 60 && cairoNow.minutes <= GRID_END_HOUR * 60
      ? ((cairoNow.minutes - GRID_START_HOUR * 60) / 60) * HOUR_HEIGHT_PX
      : null;

  return (
    <div className="space-y-6">
      {/* Header & Toolbar */}
      <Card className="p-4 sm:p-5 border border-border space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-black text-foreground flex items-center gap-2">
                <CalendarDays className="w-6 h-6 text-brand-cyan-500" />
                <span>جدول الحصص الأسبوعي</span>
              </h2>
              <Badge variant="outline" className="text-[11px] font-bold">
                <Clock className="w-3 h-3 ml-1 text-brand-cyan-500" />
                بتوقيت القاهرة (Africa/Cairo)
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              من {formatArabicDateFull(weekStart)} إلى {formatArabicDateFull(weekEnd)} ·{' '}
              <strong className="text-foreground">{weekSessions.length}</strong> حصة في هذا الأسبوع
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-border bg-muted/30 p-1">
              <Button type="button" size="sm" variant="ghost" onClick={() => shiftWeek(-7)} aria-label="الأسبوع السابق">
                <ChevronRight className="w-4 h-4 ml-1" />
                السابق
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={jumpToCurrentWeek}>
                هذا الأسبوع
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => shiftWeek(7)} aria-label="الأسبوع التالي">
                التالي
                <ChevronLeft className="w-4 h-4 mr-1" />
              </Button>
            </div>

            <div className="flex items-center rounded-xl border border-border bg-muted/30 p-1">
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'week' ? 'bg-brand-cyan-600 text-white' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                أسبوعي
              </button>
              <button
                type="button"
                onClick={() => setViewMode('day')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'day' ? 'bg-brand-cyan-600 text-white' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                يومي
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  viewMode === 'list' ? 'bg-brand-cyan-600 text-white' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                قائمة
              </button>
            </div>

            <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="w-4 h-4 ml-1" />
              طباعة
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={handleExportPdf} disabled={exportingPdf || weekSessions.length === 0}>
              <FileDown className="w-4 h-4 ml-1" />
              {exportingPdf ? 'جارٍ التصدير...' : 'PDF'}
            </Button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-border/60">
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            aria-label="تصفية بالفرع"
            className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold"
          >
            <option value="all">كل الفروع</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nameAr}
              </option>
            ))}
          </select>

          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            aria-label="تصفية بالصف"
            className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold"
          >
            <option value="all">كل الصفوف</option>
            {filterMeta.grades.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            aria-label="تصفية بالمجموعة"
            className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold"
          >
            <option value="all">كل المجموعات</option>
            {filterMeta.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="تصفية بحالة الحصة"
            className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold"
          >
            <option value="all">كل الحالات</option>
            <option value="scheduled">مجدولة</option>
            <option value="in_progress">جارية الآن</option>
            <option value="completed">مكتملة</option>
            <option value="inactive">ملغاة / مؤجلة</option>
          </select>
        </div>
      </Card>

      {/* Main Timetable View */}
      {viewMode === 'week' && (
        <>
          {/* Desktop 7-Day Hourly Vertical Calendar */}
          <Card className="hidden md:block overflow-hidden border border-border">
            <div className="grid grid-cols-[72px_repeat(7,minmax(0,1fr))] border-b border-border bg-muted/40">
              <div className="p-3 text-[11px] font-black text-muted-foreground text-center border-l border-border">
                الساعة
              </div>
              {weekDays.map((day) => {
                const isToday = day.date === cairoNow.date;
                const count = weekSessions.filter((s) => s.date === day.date).length;
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => {
                      setSelectedDayIndex(day.index);
                      setViewMode('day');
                    }}
                    className={`p-2.5 text-center border-l border-border last:border-l-0 transition-colors hover:bg-brand-cyan-500/10 ${
                      isToday ? 'bg-brand-cyan-500/12' : ''
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span className={`text-xs font-black ${isToday ? 'text-brand-cyan-600' : 'text-foreground'}`}>
                        {day.labelAr}
                      </span>
                      {isToday && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-brand-cyan-600 text-white font-bold">
                          اليوم
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      {day.shortDateLabel} {count > 0 ? `· ${count} حصة` : ''}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="overflow-x-auto">
              <div
                className="grid grid-cols-[72px_repeat(7,minmax(0,1fr))] relative"
                style={{ height: `${HOURS.length * HOUR_HEIGHT_PX}px` }}
              >
                {/* Time ruler */}
                <div className="border-l border-border bg-muted/15 relative">
                  {HOURS.map((hour) => (
                    <div
                      key={hour}
                      className="border-b border-border/50 px-1.5 flex items-start justify-center pt-1 text-[10px] font-bold text-muted-foreground"
                      style={{ height: `${HOUR_HEIGHT_PX}px` }}
                    >
                      {formatArabic12Hour(`${String(hour).padStart(2, '0')}:00`)}
                    </div>
                  ))}
                </div>

                {/* 7 Day Columns */}
                {weekDays.map((day) => {
                  const isToday = day.date === cairoNow.date;
                  const colSessions = weekSessions.filter((s) => s.date === day.date);

                  return (
                    <div
                      key={day.date}
                      className={`relative border-l border-border last:border-l-0 ${
                        isToday ? 'bg-brand-cyan-500/[0.03]' : ''
                      }`}
                    >
                      {HOURS.map((hour) => (
                        <div
                          key={hour}
                          className="border-b border-border/40"
                          style={{ height: `${HOUR_HEIGHT_PX}px` }}
                        />
                      ))}

                      {isToday && nowIndicatorTop !== null && (
                        <div
                          className="absolute inset-x-0 z-20 pointer-events-none flex items-center"
                          style={{ top: `${nowIndicatorTop}px` }}
                        >
                          <span className="h-2.5 w-2.5 rounded-full bg-rose-500 -mr-1" />
                          <div className="h-[2px] flex-1 bg-rose-500/80" />
                        </div>
                      )}

                      {colSessions.map((session) => {
                        const startMin = Math.max(GRID_START_HOUR * 60, timeToMinutes(session.startTime));
                        const endMin = Math.min(GRID_END_HOUR * 60, timeToMinutes(session.endTime));
                        const duration = Math.max(40, endMin - startMin);
                        const top = ((startMin - GRID_START_HOUR * 60) / 60) * HOUR_HEIGHT_PX + 2;
                        const height = Math.max(46, (duration / 60) * HOUR_HEIGHT_PX - 4);
                        const conflicts = conflictsBySessionId.get(session.id) ?? [];
                        const hasConflict = conflicts.some((c) => c.severity === 'error');
                        const isCanceled = session.status === 'canceled' || session.status === 'postponed';

                        return (
                          <button
                            key={session.id}
                            type="button"
                            onClick={() => setSelectedSession(session)}
                            style={{ top: `${top}px`, height: `${height}px` }}
                            className={`absolute inset-x-1 z-10 rounded-xl p-2 text-right border shadow-xs transition-all hover:shadow-md hover:scale-[1.01] overflow-hidden flex flex-col justify-between ${
                              isCanceled
                                ? 'bg-muted/80 border-border text-muted-foreground opacity-70'
                                : hasConflict
                                  ? 'bg-rose-500/15 border-rose-500/60 text-foreground'
                                  : 'bg-brand-cyan-500/15 border-brand-cyan-500/40 text-foreground hover:bg-brand-cyan-500/20'
                            }`}
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[11px] font-black truncate">{session.groupName}</span>
                                {hasConflict && <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />}
                              </div>
                              <div className="text-[10px] font-bold text-brand-cyan-700 dark:text-brand-cyan-300 truncate">
                                {formatArabic12Hour(session.startTime)} - {formatArabic12Hour(session.endTime)}
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-1 text-[10px] text-muted-foreground">
                              <span className="truncate">
                                {session.classroomName || 'قاعة'}
                                {session.branchName ? ` · ${session.branchName}` : ''}
                              </span>
                              <span className="font-bold shrink-0">{session.enrolledCount} ط</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </Card>

          {/* Mobile Responsive Day Selector Fallback */}
          <div className="md:hidden space-y-3">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {weekDays.map((day) => {
                const selected = day.index === selectedDayIndex;
                const count = weekSessions.filter((s) => s.date === day.date).length;
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => setSelectedDayIndex(day.index)}
                    className={`shrink-0 rounded-2xl px-3.5 py-2 border text-center transition-colors ${
                      selected
                        ? 'bg-brand-cyan-600 text-white border-brand-cyan-600'
                        : 'bg-card border-border text-foreground'
                    }`}
                  >
                    <div className="text-xs font-black">{day.labelAr}</div>
                    <div className="text-[10px] opacity-80">
                      {day.shortDateLabel} · {count}
                    </div>
                  </button>
                );
              })}
            </div>
            <DayAgendaCards
              dateLabel={formatArabicDateFull(dayAnchor.date)}
              sessions={daySessions}
              conflictsBySessionId={conflictsBySessionId}
              onSelectSession={setSelectedSession}
            />
          </div>
        </>
      )}

      {viewMode === 'day' && (
        <div className="space-y-4">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {weekDays.map((day) => {
              const selected = day.index === selectedDayIndex;
              const count = weekSessions.filter((s) => s.date === day.date).length;
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => setSelectedDayIndex(day.index)}
                  className={`shrink-0 rounded-2xl px-4 py-2.5 border text-center transition-colors ${
                    selected
                      ? 'bg-brand-cyan-600 text-white border-brand-cyan-600'
                      : 'bg-card border-border text-foreground hover:border-brand-cyan-500/40'
                  }`}
                >
                  <div className="text-xs font-black">{day.labelAr}</div>
                  <div className="text-[11px] opacity-85">
                    {day.shortDateLabel} · {count} حصة
                  </div>
                </button>
              );
            })}
          </div>
          <DayAgendaCards
            dateLabel={formatArabicDateFull(dayAnchor.date)}
            sessions={daySessions}
            conflictsBySessionId={conflictsBySessionId}
            onSelectSession={setSelectedSession}
          />
        </div>
      )}

      {viewMode === 'list' && (
        <div className="space-y-4">
          {weekSessions.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground border border-border">
              لا توجد حصص مجدولة مطابقة للفلاتر خلال هذا الأسبوع.
            </Card>
          ) : (
            weekDays.map((day) => {
              const items = weekSessions.filter((s) => s.date === day.date);
              if (items.length === 0) return null;
              return (
                <DayAgendaCards
                  key={day.date}
                  dateLabel={formatArabicDateFull(day.date)}
                  sessions={items}
                  conflictsBySessionId={conflictsBySessionId}
                  onSelectSession={setSelectedSession}
                />
              );
            })
          )}
        </div>
      )}

      {/* Real Persisted Classroom Availability & Reservations Panel */}
      <Card className="p-5 border border-border space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-xl bg-brand-cyan-500/15 text-brand-cyan-600 flex items-center justify-center">
              <DoorOpen className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-base font-black text-foreground">حالة القاعات والفترات المتاحة</h3>
              <p className="text-xs text-muted-foreground">
                فحص فوري لتوافر قاعات السنتر الفعلية واكتشاف التعارضات قبل طلب حصة إضافية أو تعديل موعد
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={checkDate}
              onChange={(e) => setCheckDate(e.target.value)}
              aria-label="تاريخ فحص القاعات"
              className="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
            />
            <input
              type="time"
              value={checkStart}
              onChange={(e) => setCheckStart(e.target.value)}
              aria-label="من الساعة"
              className="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
            />
            <input
              type="time"
              value={checkEnd}
              onChange={(e) => setCheckEnd(e.target.value)}
              aria-label="إلى الساعة"
              className="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
            />
            <select
              value={checkBranchId}
              onChange={(e) => setCheckBranchId(e.target.value)}
              aria-label="فرع فحص القاعات"
              className="h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
            >
              <option value="all">كل الفروع</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nameAr}
                </option>
              ))}
            </select>
          </div>
        </div>

        {roomAvailability.length === 0 ? (
          <p className="text-xs text-muted-foreground">لا توجد قاعات مسجلة للفرع المحدد.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {roomAvailability.map(({ classroom, status, statusLabelAr, blockingLabel }) => {
              const badgeStyle = AVAILABILITY_BADGES[status] ?? AVAILABILITY_BADGES.available;
              return (
                <div
                  key={classroom.id}
                  className="rounded-2xl border border-border bg-muted/20 p-4 flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-black text-foreground">{classroom.nameAr}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {classroom.branchName || 'الفرع الرئيسي'} · سعة {classroom.capacity} طالب
                      </div>
                    </div>
                    <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${badgeStyle.cls}`}>
                      {statusLabelAr}
                    </span>
                  </div>

                  {blockingLabel ? (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold">{blockingLabel}</p>
                  ) : (
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-emerald-600 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        متاحة من {formatArabic12Hour(checkStart)} إلى {formatArabic12Hour(checkEnd)}
                      </span>
                      {onRequestExtraSession && portal.groups.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onRequestExtraSession({
                              groupId: portal.groups[0]?.id,
                              date: checkDate,
                              startTime: checkStart,
                            })
                          }
                          className="text-[11px] font-black text-brand-cyan-600 hover:underline flex items-center gap-1"
                        >
                          <PlusCircle className="w-3 h-3" />
                          طلب حجز
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Lesson Detail Drawer */}
      {selectedSession && (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label={`تفاصيل الحصة ${selectedSession.groupName}`}
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setSelectedSession(null)}
        >
          <div
            className="w-full max-w-md h-full bg-card text-card-foreground border-r border-border shadow-2xl p-6 overflow-y-auto space-y-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
              <div className="space-y-1">
                <h3 className="text-lg font-black text-foreground">{selectedSession.groupName}</h3>
                <p className="text-xs text-muted-foreground">{formatArabicDateFull(selectedSession.date)}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSession(null)}
                aria-label="إغلاق تفاصيل الحصة"
                className="h-9 w-9 rounded-xl hover:bg-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 rounded-2xl border border-border bg-muted/25 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">التوقيت:</span>
                <span className="font-black text-brand-cyan-600">
                  {formatArabic12Hour(selectedSession.startTime)} — {formatArabic12Hour(selectedSession.endTime)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">القاعة:</span>
                <span className="font-bold">{selectedSession.classroomName || 'غير محددة'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">الفرع:</span>
                <span className="font-bold">{selectedSession.branchName || centerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">الطلاب المقيدون:</span>
                <span className="font-bold flex items-center gap-1">
                  <Users className="w-4 h-4 text-brand-cyan-500" />
                  {selectedSession.enrolledCount} طالب
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">الحالة:</span>
                <Badge variant={STATUS_BADGES[selectedSession.status]?.variant ?? 'outline'}>
                  {STATUS_BADGES[selectedSession.status]?.label ?? selectedSession.status}
                </Badge>
              </div>
            </div>

            {(conflictsBySessionId.get(selectedSession.id) ?? []).length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-black text-rose-600 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  تنبيهات التداخل والجدول
                </h4>
                {(conflictsBySessionId.get(selectedSession.id) ?? []).map((c, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xl border p-3 text-xs font-semibold ${
                      c.severity === 'error'
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {c.messageAr}
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3">
              <p className="text-xs text-muted-foreground leading-relaxed">
                لا يمكن تعديل مواعيد الجدول الرسمي للسنتر مباشرةً من بوابة المعلم؛ يمكنك إرسال طلب حصة إضافية أو إعادة جدولة لإدارة السنتر.
              </p>
              {onRequestExtraSession && portal.groups.some((g) => g.id === selectedSession.groupId) && (
                <Button
                  type="button"
                  variant="cyan"
                  className="w-full"
                  onClick={() => {
                    const s = selectedSession;
                    setSelectedSession(null);
                    onRequestExtraSession({
                      groupId: s.groupId,
                      date: s.date,
                      startTime: s.startTime,
                    });
                  }}
                >
                  <PlusCircle className="w-4 h-4 ml-1.5" />
                  طلب موعد إضافي / إعادة جدولة
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DayAgendaCards({
  dateLabel,
  sessions,
  conflictsBySessionId,
  onSelectSession,
}: {
  dateLabel: string;
  sessions: TimetableSessionItem[];
  conflictsBySessionId: Map<string, ReturnType<typeof detectTimetableConflicts>>;
  onSelectSession: (session: TimetableSessionItem) => void;
}) {
  return (
    <Card className="p-4 border border-border space-y-3">
      <div className="flex items-center justify-between border-b border-border pb-2.5">
        <h3 className="text-sm font-black text-foreground">{dateLabel}</h3>
        <Badge variant="cyan">{sessions.length} حصة</Badge>
      </div>
      {sessions.length === 0 ? (
        <p className="text-xs text-muted-foreground py-3 text-center">لا توجد حصص مجدولة في هذا اليوم.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {sessions.map((session) => {
            const conflicts = conflictsBySessionId.get(session.id) ?? [];
            const statusMeta = STATUS_BADGES[session.status] ?? { label: session.status, variant: 'outline' as const };
            return (
              <button
                key={session.id}
                type="button"
                onClick={() => onSelectSession(session)}
                className="text-right rounded-2xl border border-border bg-muted/20 hover:border-brand-cyan-500/50 p-4 space-y-2 transition-all"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-black text-sm text-foreground">{session.groupName}</div>
                  <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span className="font-bold text-brand-cyan-600">
                    {formatArabic12Hour(session.startTime)} - {formatArabic12Hour(session.endTime)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5" />
                    {session.classroomName || 'قاعة'} {session.branchName ? `· ${session.branchName}` : ''}
                  </span>
                  <span className="flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" />
                    {session.enrolledCount} طالب
                  </span>
                </div>
                {conflicts.length > 0 && (
                  <div className="text-[11px] font-bold text-rose-600 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {conflicts[0].messageAr}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </Card>
  );
}

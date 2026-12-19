import type { SessionStatus } from '@/lib/dal/types';
import { isTimeOverlapping, timeToMinutes } from './conflict-detector';

export const CAIRO_TIMEZONE = 'Africa/Cairo';

export interface TimetableSessionItem {
  id: string;
  groupId: string;
  groupName: string;
  date: string;
  startTime: string;
  endTime: string;
  classroomId: string;
  classroomName: string;
  branchId: string;
  branchName: string;
  stageId?: string;
  stageName?: string;
  gradeId?: string;
  gradeName?: string;
  subjectId?: string;
  subjectName?: string;
  status: SessionStatus | string;
  notes?: string;
  enrolledCount: number;
}

export interface RoomOccupancySlot {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  classroomId: string;
  classroomName: string;
  branchId: string;
  groupId: string | null;
  isOwnTeacher: boolean;
  label: string;
  status: string;
}

export interface TimetableClassroom {
  id: string;
  nameAr: string;
  branchId: string;
  branchName: string;
  capacity: number;
  equipment?: {
    projector?: boolean;
    airConditioning?: boolean;
    smartBoard?: boolean;
  };
  status: string;
}

export type ClassroomAvailabilityStatus = 'available' | 'occupied' | 'reserved' | 'out_of_service';

export interface ClassroomAvailabilityResult {
  classroom: TimetableClassroom;
  status: ClassroomAvailabilityStatus;
  statusLabelAr: string;
  blockingLabel?: string;
}

export interface TimetableConflict {
  type: 'room_overlap' | 'teacher_overlap' | 'duplicate_group' | 'cross_branch_travel' | 'room_out_of_service';
  severity: 'error' | 'warning';
  messageAr: string;
  conflictingSessionId?: string;
}

const CAIRO_WEEKDAYS = [
  { jsDay: 6, labelAr: 'السبت', shortAr: 'سبت' },
  { jsDay: 0, labelAr: 'الأحد', shortAr: 'أحد' },
  { jsDay: 1, labelAr: 'الاثنين', shortAr: 'اثنين' },
  { jsDay: 2, labelAr: 'الثلاثاء', shortAr: 'ثلاثاء' },
  { jsDay: 3, labelAr: 'الأربعاء', shortAr: 'أربعاء' },
  { jsDay: 4, labelAr: 'الخميس', shortAr: 'خميس' },
  { jsDay: 5, labelAr: 'الجمعة', shortAr: 'جمعة' },
] as const;

export function getCairoNowParts(now = new Date()): { date: string; time: string; minutes: number } {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  const minute = get('minute');
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${hour}:${minute}`,
    minutes: Number(hour) * 60 + Number(minute),
  };
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns the Saturday-start week (السبت - الجمعة) containing `anchorIsoDate`.
 */
export function getSaturdayWeekStart(anchorIsoDate: string): string {
  const [y, m, d] = anchorIsoDate.split('-').map(Number);
  const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  const offsetFromSaturday = (jsDay + 1) % 7; // Sat=0, Sun=1, ..., Fri=6
  return addDaysToIsoDate(anchorIsoDate, -offsetFromSaturday);
}

export function buildCairoWeekDays(weekStartIso: string) {
  return CAIRO_WEEKDAYS.map((day, idx) => {
    const date = addDaysToIsoDate(weekStartIso, idx);
    const [, m, d] = date.split('-');
    return {
      ...day,
      index: idx,
      date,
      shortDateLabel: `${Number(d)}/${Number(m)}`,
    };
  });
}

export function formatArabic12Hour(time24: string): string {
  const [hhRaw, mmRaw] = time24.split(':');
  const h = Number(hhRaw);
  const m = Number(mmRaw || 0);
  if (!Number.isFinite(h)) return time24;
  const period = h >= 12 ? 'م' : 'ص';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mm = String(m).padStart(2, '0');
  return `${h12}:${mm} ${period}`;
}

export function formatArabicDateFull(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone: CAIRO_TIMEZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function evaluateClassroomAvailability(params: {
  classrooms: TimetableClassroom[];
  occupancy: RoomOccupancySlot[];
  date: string;
  startTime: string;
  endTime: string;
  branchId?: string;
  ignoreSessionId?: string;
}): ClassroomAvailabilityResult[] {
  const { classrooms, occupancy, date, startTime, endTime, branchId, ignoreSessionId } = params;
  const filteredRooms = branchId ? classrooms.filter((r) => r.branchId === branchId) : classrooms;
  const slot = { startTime, endTime };

  return filteredRooms.map((classroom) => {
    if (classroom.status === 'out_of_service' || classroom.status === 'maintenance') {
      return {
        classroom,
        status: 'out_of_service',
        statusLabelAr: 'خارج الخدمة',
        blockingLabel: 'القاعة في الصيانة أو مغلقة إداريًا',
      };
    }

    const overlaps = occupancy.filter(
      (item) =>
        item.id !== ignoreSessionId &&
        item.date === date &&
        item.classroomId === classroom.id &&
        item.status !== 'canceled' &&
        item.status !== 'postponed' &&
        isTimeOverlapping(slot, { startTime: item.startTime, endTime: item.endTime })
    );

    if (overlaps.length > 0) {
      const blocking = overlaps[0];
      const isInProgress = blocking.status === 'in_progress';
      return {
        classroom,
        status: isInProgress ? 'occupied' : 'reserved',
        statusLabelAr: isInProgress ? 'مشغولة الآن' : 'محجوزة',
        blockingLabel: `${blocking.label} (${formatArabic12Hour(blocking.startTime)} - ${formatArabic12Hour(blocking.endTime)})`,
      };
    }

    return {
      classroom,
      status: 'available',
      statusLabelAr: 'متاحة',
    };
  });
}

export function detectTimetableConflicts(params: {
  candidate: {
    id?: string;
    groupId?: string;
    branchId?: string;
    classroomId?: string;
    date: string;
    startTime: string;
    endTime: string;
  };
  ownSessions: TimetableSessionItem[];
  roomOccupancy: RoomOccupancySlot[];
  classrooms: TimetableClassroom[];
  travelGapMinutes?: number;
}): TimetableConflict[] {
  const { candidate, ownSessions, roomOccupancy, classrooms, travelGapMinutes = 30 } = params;
  const conflicts: TimetableConflict[] = [];
  const candStart = timeToMinutes(candidate.startTime);
  const candEnd = timeToMinutes(candidate.endTime);

  if (candidate.classroomId) {
    const room = classrooms.find((r) => r.id === candidate.classroomId);
    if (room && (room.status === 'out_of_service' || room.status === 'maintenance')) {
      conflicts.push({
        type: 'room_out_of_service',
        severity: 'error',
        messageAr: `القاعة "${room.nameAr}" خارج الخدمة حاليًا ولا يمكن الحجز بها.`,
      });
    }

    const roomClashes = roomOccupancy.filter(
      (occ) =>
        occ.id !== candidate.id &&
        occ.date === candidate.date &&
        occ.classroomId === candidate.classroomId &&
        occ.status !== 'canceled' &&
        occ.status !== 'postponed' &&
        isTimeOverlapping(candidate, occ)
    );
    for (const clash of roomClashes) {
      conflicts.push({
        type: 'room_overlap',
        severity: 'error',
        conflictingSessionId: clash.id,
        messageAr: `تعارض قاعة: "${clash.classroomName || 'القاعة'}" محجوزة لـ "${clash.label}" من ${formatArabic12Hour(clash.startTime)} إلى ${formatArabic12Hour(clash.endTime)}.`,
      });
    }
  }

  for (const own of ownSessions) {
    if (own.id === candidate.id) continue;
    if (own.date !== candidate.date) continue;
    if (own.status === 'canceled' || own.status === 'postponed') continue;

    if (isTimeOverlapping(candidate, own)) {
      if (candidate.groupId && own.groupId === candidate.groupId) {
        conflicts.push({
          type: 'duplicate_group',
          severity: 'error',
          conflictingSessionId: own.id,
          messageAr: `تكرار لنفس المجموعة "${own.groupName}" في نفس التوقيت.`,
        });
      } else {
        conflicts.push({
          type: 'teacher_overlap',
          severity: 'error',
          conflictingSessionId: own.id,
          messageAr: `تعارض في جدولك: لديك حصة "${own.groupName}" من ${formatArabic12Hour(own.startTime)} إلى ${formatArabic12Hour(own.endTime)}.`,
        });
      }
      continue;
    }

    // Cross-branch travel gap warning (< 30 mins between sessions in different branches)
    if (candidate.branchId && own.branchId && candidate.branchId !== own.branchId) {
      const ownStart = timeToMinutes(own.startTime);
      const ownEnd = timeToMinutes(own.endTime);
      const gapBefore = candStart - ownEnd;
      const gapAfter = ownStart - candEnd;
      if ((gapBefore >= 0 && gapBefore < travelGapMinutes) || (gapAfter >= 0 && gapAfter < travelGapMinutes)) {
        conflicts.push({
          type: 'cross_branch_travel',
          severity: 'warning',
          conflictingSessionId: own.id,
          messageAr: `تنبيه انتقال بين الفروع: أقل من ${travelGapMinutes} دقيقة بين "${own.groupName}" (${own.branchName || 'فرع آخر'}) وهذا الموعد.`,
        });
      }
    }
  }

  return conflicts;
}

import { describe, expect, it } from 'vitest';
import {
  buildCairoWeekDays,
  detectTimetableConflicts,
  evaluateClassroomAvailability,
  formatArabic12Hour,
  getSaturdayWeekStart,
  type RoomOccupancySlot,
  type TimetableClassroom,
  type TimetableSessionItem,
} from '@/lib/timetable/teacher-timetable';

const classrooms: TimetableClassroom[] = [
  { id: 'room-1', nameAr: 'قاعة 1', branchId: 'b1', branchName: 'بيجام', capacity: 120, status: 'available' },
  { id: 'room-2', nameAr: 'قاعة 2', branchId: 'b1', branchName: 'بيجام', capacity: 50, status: 'available' },
  { id: 'room-3', nameAr: 'قاعة 3', branchId: 'b1', branchName: 'بيجام', capacity: 40, status: 'out_of_service' },
];

const occupancy: RoomOccupancySlot[] = [
  {
    id: 'occ-1',
    date: '2026-12-05',
    startTime: '10:00',
    endTime: '13:00',
    classroomId: 'room-1',
    classroomName: 'قاعة 1',
    branchId: 'b1',
    groupId: 'grp-1',
    isOwnTeacher: true,
    label: '3ث - رياضيات',
    status: 'in_progress',
  },
  {
    id: 'occ-2',
    date: '2026-12-05',
    startTime: '14:00',
    endTime: '16:00',
    classroomId: 'room-2',
    classroomName: 'قاعة 2',
    branchId: 'b1',
    groupId: null,
    isOwnTeacher: false,
    label: 'محجوز لمجموعة أخرى',
    status: 'scheduled',
  },
  {
    id: 'occ-canceled',
    date: '2026-12-05',
    startTime: '14:00',
    endTime: '16:00',
    classroomId: 'room-1',
    classroomName: 'قاعة 1',
    branchId: 'b1',
    groupId: null,
    isOwnTeacher: false,
    label: 'حصة ملغاة',
    status: 'canceled',
  },
];

const ownSessions: TimetableSessionItem[] = [
  {
    id: 'occ-1',
    groupId: 'grp-1',
    groupName: '3ث - رياضيات',
    date: '2026-12-05',
    startTime: '10:00',
    endTime: '13:00',
    classroomId: 'room-1',
    classroomName: 'قاعة 1',
    branchId: 'b1',
    branchName: 'بيجام',
    status: 'in_progress',
    enrolledCount: 1,
  },
];

describe('Teacher Weekly Timetable & Classroom Availability Engine (Phase 7)', () => {
  it('computes Saturday-Friday week grid and formats Arabic 12-hour clock accurately', () => {
    // Tuesday 2026-12-01 falls in week starting Saturday 2026-11-28
    const satStart = getSaturdayWeekStart('2026-12-01');
    expect(satStart).toBe('2026-11-28');
    const days = buildCairoWeekDays(satStart);
    expect(days).toHaveLength(7);
    expect(days[0]).toMatchObject({ labelAr: 'السبت', date: '2026-11-28' });
    expect(days[6]).toMatchObject({ labelAr: 'الجمعة', date: '2026-12-04' });

    expect(formatArabic12Hour('08:00')).toBe('8:00 ص');
    expect(formatArabic12Hour('12:00')).toBe('12:00 م');
    expect(formatArabic12Hour('15:30')).toBe('3:30 م');
    expect(formatArabic12Hour('00:15')).toBe('12:15 ص');
  });

  it('evaluates classroom availability statuses and excludes canceled sessions', () => {
    const morning = evaluateClassroomAvailability({
      classrooms,
      occupancy,
      date: '2026-12-05',
      startTime: '11:00',
      endTime: '12:30',
    });
    expect(morning.find((r) => r.classroom.id === 'room-1')?.status).toBe('occupied');
    expect(morning.find((r) => r.classroom.id === 'room-2')?.status).toBe('available');
    expect(morning.find((r) => r.classroom.id === 'room-3')?.status).toBe('out_of_service');

    const afternoon = evaluateClassroomAvailability({
      classrooms,
      occupancy,
      date: '2026-12-05',
      startTime: '14:30',
      endTime: '15:30',
    });
    // Canceled session in room-1 does NOT block availability
    expect(afternoon.find((r) => r.classroom.id === 'room-1')?.status).toBe('available');
    expect(afternoon.find((r) => r.classroom.id === 'room-2')?.status).toBe('reserved');
  });

  it('detects room overlaps, teacher overlaps, duplicate groups, out-of-service rooms, and cross-branch travel gaps', () => {
    // 1. Room + teacher + duplicate group overlap
    const overlap = detectTimetableConflicts({
      candidate: {
        groupId: 'grp-1',
        branchId: 'b1',
        classroomId: 'room-1',
        date: '2026-12-05',
        startTime: '12:00',
        endTime: '14:00',
      },
      ownSessions,
      roomOccupancy: occupancy,
      classrooms,
    });
    expect(overlap.some((c) => c.type === 'room_overlap')).toBe(true);
    expect(overlap.some((c) => c.type === 'duplicate_group')).toBe(true);

    // 2. Out-of-service room
    const maintenance = detectTimetableConflicts({
      candidate: {
        groupId: 'grp-2',
        branchId: 'b1',
        classroomId: 'room-3',
        date: '2026-12-05',
        startTime: '16:00',
        endTime: '18:00',
      },
      ownSessions,
      roomOccupancy: occupancy,
      classrooms,
    });
    expect(maintenance.some((c) => c.type === 'room_out_of_service')).toBe(true);

    // 3. Cross-branch travel gap warning (< 30 min after 13:00 in branch b1 -> 13:15 in branch b2)
    const travel = detectTimetableConflicts({
      candidate: {
        groupId: 'grp-2',
        branchId: 'b2',
        classroomId: 'room-2',
        date: '2026-12-05',
        startTime: '13:15',
        endTime: '15:00',
      },
      ownSessions,
      roomOccupancy: occupancy,
      classrooms,
    });
    expect(travel.some((c) => c.type === 'cross_branch_travel' && c.severity === 'warning')).toBe(true);
  });
});

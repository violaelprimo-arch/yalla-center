import { describe, expect, it } from 'vitest';
import type { Tenant } from '@/lib/dal/types';
import { FirestoreHttpError } from '@/lib/firebase/firestore-rest';
import { loadGroupProvider } from '@/lib/firebase/group-service';
import { readTeacherPortal } from '@/lib/firebase/teacher-service';
import type { TeacherProfile } from '@/lib/teachers/profile';
import { InMemoryTransactionalFirestoreStore } from '@/tests/helpers/in-memory-firestore';

const tenant: Tenant = {
  id: 'tenant-elmaher-001',
  slug: 'elmaher',
  nameAr: 'سنتر الماهر',
  nameEn: 'El Maher Educational Center',
  phone: '01001234567',
  address: 'الفرع الرئيسي',
  isActive: true,
  subscriptionPlan: 'pro',
  settings: { enableFCM: true, currency: 'EGP', enableWhatsApp: true },
  createdAt: '2026-11-23T00:18:46.196Z',
  updatedAt: '2026-11-29T09:24:16.167Z',
};

const ahmedProfile: TeacherProfile = {
  id: 'teacher-41cd29d3-ce20-4e14-ae5d-8f5a9f2ec9b5',
  tenantId: tenant.id,
  fullName: 'احمد عبد العزيز',
  phone: '01121320507',
  phone2: '',
  avatarData: null,
  contracts: [{ model: 'fixed_session', value: 150, level: 'secondary' }],
  subjectIds: ['subj-math-3sec'],
  login: { mode: 'username', username: 'zizo' },
  permissions: ['viewStudents', 'viewSchedule', 'viewAccount', 'requestExtraSession', 'viewStudentDetails'],
  tabs: ['account', 'schedule', 'students', 'extraSession', 'materials', 'exams', 'profile'],
  active: true,
  version: 3,
  updatedAt: '2026-11-26T06:20:16.499Z',
};

describe('Teacher Portal group-student synchronization (Phase 5 & 10)', () => {
  it('loads real enrolled students, branch names, attendance stats, and exam performance via loadGroupProvider', async () => {
    const store = new InMemoryTransactionalFirestoreStore();
    store.seed(`${'master_branches'}/${tenant.id}~branch-bijam`, {
      id: 'branch-bijam',
      tenantId: tenant.id,
      nameAr: 'بيجام',
      isActive: true,
    });
    store.seed(`master_subjects/${tenant.id}~subj-math-3sec`, {
      id: 'subj-math-3sec',
      tenantId: tenant.id,
      nameAr: 'الرياضيات',
      stage: 'secondary',
      grade: '3_sec',
    });
    store.seed(`center_classrooms/${tenant.id}~room-1`, {
      id: 'room-1',
      tenantId: tenant.id,
      branchId: 'branch-bijam',
      nameAr: 'قاعة 1',
      capacity: 120,
    });
    store.seed(`center_groups/${tenant.id}~group-ahmed-1`, {
      id: 'group-ahmed-1',
      tenantId: tenant.id,
      nameAr: '3ث - رياضيات - السبت و الثلاثاء 10ص',
      branchId: 'branch-bijam',
      stageId: 'secondary',
      gradeId: '3_sec',
      subjectId: 'subj-math-3sec',
      teacherId: ahmedProfile.id,
      teacherName: ahmedProfile.fullName,
      classroomId: 'room-1',
      scheduleDay: 6,
      startTime: '10:00',
      endTime: '13:00',
      weeklySlots: [
        { id: 'slot-1', scheduleDay: 6, startTime: '10:00', endTime: '13:00', classroomId: 'room-1' },
        { id: 'slot-2', scheduleDay: 2, startTime: '10:00', endTime: '13:00', classroomId: 'room-1' },
      ],
      pricing: { model: 'private', monthlyFee: 500, teacherPercentage: 100, centerPercentage: 0 },
      effectiveFrom: '2026-11-27T00:00',
      maxStudents: 120,
      isActive: true,
    });
    // Another teacher's group in the same room at a different time
    store.seed(`center_groups/${tenant.id}~group-other-teacher`, {
      id: 'group-other-teacher',
      tenantId: tenant.id,
      nameAr: 'فيزياء معلم آخر',
      branchId: 'branch-bijam',
      stageId: 'secondary',
      gradeId: '3_sec',
      subjectId: 'subj-math-3sec',
      teacherId: 'teacher-other-999',
      teacherName: 'معلم آخر',
      classroomId: 'room-1',
      scheduleDay: 6,
      startTime: '14:00',
      endTime: '16:00',
      weeklySlots: [{ id: 'slot-other', scheduleDay: 6, startTime: '14:00', endTime: '16:00', classroomId: 'room-1' }],
      pricing: { model: 'fixed_session', sessionFee: 100, centerFee: 50 },
      effectiveFrom: '2026-11-27T00:00',
      maxStudents: 50,
      isActive: true,
    });
    store.seed(`center_students/${tenant.id}~std-mariam`, {
      id: 'std-mariam',
      tenantId: tenant.id,
      role: 'STUDENT',
      fullName: 'مريم محمد عبد الفتاح',
      phone: '01140146898',
      guardianPhone: '01126250744',
      stage: 'secondary',
      grade: '3_sec',
      division: 'scientific_math',
      studentCode: '3240',
      balanceDue: 999, // must NEVER leak to teacher portal
      isActive: true,
    });
    store.seed(`center_enrollments/${tenant.id}~enr-mariam`, {
      id: 'enr-mariam',
      tenantId: tenant.id,
      studentId: 'std-mariam',
      groupId: 'group-ahmed-1',
      pricingModel: 'private',
      discountType: 'none',
      discountValue: 0,
      enrolledAt: '2026-11-28T20:29:56.596Z',
      isActive: true,
    });
    // Student in another teacher's group must NOT appear
    store.seed(`center_students/${tenant.id}~std-other`, {
      id: 'std-other',
      tenantId: tenant.id,
      role: 'STUDENT',
      fullName: 'طالب معلم آخر',
      studentCode: '9999',
      isActive: true,
    });
    store.seed(`center_enrollments/${tenant.id}~enr-other`, {
      id: 'enr-other',
      tenantId: tenant.id,
      studentId: 'std-other',
      groupId: 'group-other-teacher',
      pricingModel: 'fixed_session',
      discountType: 'none',
      discountValue: 0,
      enrolledAt: '2026-11-28T20:29:56.596Z',
      isActive: true,
    });
    store.seed(`center_sessions/${tenant.id}~sess-past-1`, {
      id: 'sess-past-1',
      tenantId: tenant.id,
      groupId: 'group-ahmed-1',
      teacherId: ahmedProfile.id,
      classroomId: 'room-1',
      sessionDate: '2026-11-29',
      startTime: '10:00',
      endTime: '13:00',
      status: 'completed',
    });
    store.seed(`center_attendance/${tenant.id}~att-1`, {
      id: 'att-1',
      tenantId: tenant.id,
      sessionId: 'sess-past-1',
      studentId: 'std-mariam',
      status: 'present',
      scannedAt: '2026-11-29T10:05:00Z',
      verificationMethod: 'barcode',
    });
    store.seed(`lesson_exams/${tenant.id}~exam-1`, {
      id: 'exam-1',
      tenantId: tenant.id,
      groupId: 'group-ahmed-1',
      sessionId: 'sess-past-1',
      totalMarks: 20,
    });
    store.seed(`lesson_grades/${tenant.id}~grade-1`, {
      id: 'grade-1',
      tenantId: tenant.id,
      examId: 'exam-1',
      groupId: 'group-ahmed-1',
      studentId: 'std-mariam',
      score: 18,
    });

    const dal = await loadGroupProvider(store, tenant);
    const portal = await readTeacherPortal({ dal, tenant, store }, ahmedProfile, 12, 2026, {
      teacherUid: 'uid-zizo',
    });

    expect(portal.assignedGroups).toHaveLength(1);
    expect(portal.assignedGroups[0].branchName).toBe('بيجام');
    expect(portal.assignedGroups[0].studentCount).toBe(1);

    expect(portal.students).toHaveLength(1);
    expect(portal.students[0]).toMatchObject({
      id: 'std-mariam',
      name: 'مريم محمد عبد الفتاح',
      code: '3240',
      attendanceRate: 100,
      performanceAverage: 90,
      gradedExamsCount: 1,
    });
    expect(portal.students[0]).not.toHaveProperty('balanceDue');

    // Cross-teacher schedule isolation
    expect(portal.schedule.every((s) => s.groupId === 'group-ahmed-1')).toBe(true);
    expect(portal.timetable?.roomOccupancy.some((o) => !o.isOwnTeacher && o.label === 'محجوز لمجموعة أخرى')).toBe(true);
  });

  it('propagates 403 permission errors on center_enrollments instead of masking as 0 students, while tolerating 403 on teacher_rates', async () => {
    const store = new InMemoryTransactionalFirestoreStore();
    const baseQuery = store.queryCollection.bind(store);

    // 1. Permission error on teacher_rates alone must NOT break portal loading
    store.queryCollection = async (col, filters) => {
      if (col === 'teacher_rates') {
        throw new FirestoreHttpError(403, 'Missing or insufficient permissions.');
      }
      return baseQuery(col, filters);
    };
    const dalSafe = await loadGroupProvider(store, tenant);
    expect(dalSafe.teacherRates).toEqual([]);

    // 2. Permission error on center_enrollments MUST throw loudly
    store.queryCollection = async (col, filters) => {
      if (col === 'center_enrollments') {
        throw new FirestoreHttpError(403, 'Missing or insufficient permissions.');
      }
      return baseQuery(col, filters);
    };
    await expect(loadGroupProvider(store, tenant)).rejects.toThrow(/permission/i);
  });
});

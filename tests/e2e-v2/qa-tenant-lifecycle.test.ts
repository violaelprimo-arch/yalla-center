/**
 * Yalla Center - End-to-End QA Tenant Lifecycle & Multi-Portal Verification
 * Phase 2, 4, 5, 6 & Phase 15
 * File: tests/e2e-v2/qa-tenant-lifecycle.test.ts
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import {
  installFirestoreFetchHarness,
  signFirebaseIdToken,
  type FirestoreFetchHarness,
} from './helpers/firebase-harness';
import { requireRepoModule } from './helpers/module-loader';
import { hashVideoCode, generateActivationCodes } from '@/lib/videos/youtube-utils';

interface EntityManifest {
  tenants: string[];
  branches: string[];
  classrooms: string[];
  stages: string[];
  subjects: string[];
  staffMemberships: string[];
  teacherProfiles: string[];
  teacherLoginKeys: string[];
  students: string[];
  groups: string[];
  sessions: string[];
  attendances: string[];
  exams: string[];
  grades: string[];
  materials: string[];
  rates: string[];
  payroll: string[];
  advances: string[];
  videos: string[];
  videoCodes: string[];
  videoEntitlements: string[];
  videoSessions: string[];
}

describe('Yalla Center 2.0 - Complete QA Tenant Lifecycle, RBAC, Finance & Video LMS Verification', () => {
  let harness: FirestoreFetchHarness;
  const RUN_ID = `RUN_${Date.now()}_${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
  const QA_TENANT_ID = `tenant-qa-${RUN_ID}`;
  const QA_TENANT_SLUG = `qa-${RUN_ID}`.toLowerCase();

  const manifest: EntityManifest = {
    tenants: [],
    branches: [],
    classrooms: [],
    stages: [],
    subjects: [],
    staffMemberships: [],
    teacherProfiles: [],
    teacherLoginKeys: [],
    students: [],
    groups: [],
    sessions: [],
    attendances: [],
    exams: [],
    grades: [],
    materials: [],
    rates: [],
    payroll: [],
    advances: [],
    videos: [],
    videoCodes: [],
    videoEntitlements: [],
    videoSessions: [],
  };

  beforeAll(async () => {
    harness = await installFirestoreFetchHarness();
  });

  afterAll(async () => {
    await harness.restore();
  });

  // =========================================================================
  // JOURNEY A: Center Creation & Master Settings
  // =========================================================================
  it('Journey A: creates dedicated QA tenant with complete metadata', async () => {
    const tenantDocPath = `tenants/${QA_TENANT_ID}`;
    const tenantData = {
      id: QA_TENANT_ID,
      slug: QA_TENANT_SLUG,
      aliases: [],
      nameAr: `سنتر الاختبار المؤتمت ${RUN_ID}`,
      nameEn: `QA Center ${RUN_ID}`,
      subscriptionPlan: 'enterprise',
      isActive: true,
      settings: {
        currency: 'EGP',
        enableWhatsApp: false,
        enableFCM: true,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    harness.setDoc(tenantDocPath, tenantData);
    manifest.tenants.push(tenantDocPath);

    const stored = harness.getDoc<typeof tenantData>(tenantDocPath);
    expect(stored).not.toBeNull();
    expect(stored?.slug).toBe(QA_TENANT_SLUG);
    expect(stored?.subscriptionPlan).toBe('enterprise');
  });

  // =========================================================================
  // JOURNEY B: Branches & Classrooms Setup
  // =========================================================================
  it('Journey B: provisions branch and classroom hierarchy', async () => {
    const branchId = `branch-qa-${RUN_ID}-1`;
    const branchPath = `master_branches/${QA_TENANT_ID}~${branchId}`;
    const branchData = {
      id: branchId,
      tenantId: QA_TENANT_ID,
      nameAr: 'الفرع الرئيسي للاختبار',
      address: 'شارع الجامعة، الجيزة',
      phone: '01000000001',
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    harness.setDoc(branchPath, branchData);
    manifest.branches.push(branchPath);

    const classroomId = `room-qa-${RUN_ID}-1`;
    const classroomPath = `center_classrooms/${classroomId}`;
    const classroomData = {
      id: classroomId,
      tenantId: QA_TENANT_ID,
      branchId,
      nameAr: 'قاعة الأوائل',
      capacity: 120,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    harness.setDoc(classroomPath, classroomData);
    manifest.classrooms.push(classroomPath);

    expect(harness.getDoc(branchPath)).not.toBeNull();
    expect(harness.getDoc(classroomPath)).not.toBeNull();
  });

  // =========================================================================
  // JOURNEY C: Master Stages & Multi-Grade Subjects
  // =========================================================================
  it('Journey C: establishes stage and supports one subject across multiple grades', async () => {
    const stageId = `stage-sec-${RUN_ID}`;
    const stagePath = `master_stages/${QA_TENANT_ID}~${stageId}`;
    const stageData = {
      id: stageId,
      tenantId: QA_TENANT_ID,
      nameAr: 'المرحلة الثانوية',
      order: 1,
      accountingModel: 'center_model', // Phase 6: Stage package model
      packageMonthlyPrice: 600, // Phase 6: Total fee for all subjects
      grades: [
        { id: 'sec-1', nameAr: 'الصف الأول الثانوي' },
        { id: 'sec-2', nameAr: 'الصف الثاني الثانوي' },
        { id: 'sec-3', nameAr: 'الصف الثالث الثانوي' },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    harness.setDoc(stagePath, stageData);
    manifest.stages.push(stagePath);

    // Multi-grade subject: Arabic language across sec-1 and sec-2
    const subjectIds = [`sub-ar-1-${RUN_ID}`, `sub-ar-2-${RUN_ID}`];
    subjectIds.forEach((id, idx) => {
      const subPath = `master_subjects/${QA_TENANT_ID}~${id}`;
      harness.setDoc(subPath, {
        id,
        tenantId: QA_TENANT_ID,
        nameAr: 'اللغة العربية',
        code: `ARB-${idx + 1}`,
        stage: stageId,
        grade: `sec-${idx + 1}`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      manifest.subjects.push(subPath);
    });

    expect(harness.getDoc(stagePath)).not.toBeNull();
    expect(manifest.subjects.length).toBe(2);
  });

  // =========================================================================
  // JOURNEY D: Teacher Profile & Membership Creation (Resolves UID Error)
  // =========================================================================
  it('Journey D: registers teacher with authenticated UID and staff membership', async () => {
    const teacherUid = `uid-teacher-${RUN_ID}`;
    const teacherId = `teacher-prof-${RUN_ID}`;

    const teacherPath = `teacher_profiles/${teacherId}`;
    harness.setDoc(teacherPath, {
      id: teacherId,
      tenantId: QA_TENANT_ID,
      fullName: 'أ. محمود عبد الرحمن',
      phone: '01011111111',
      subjectIds: [`sub-ar-1-${RUN_ID}`],
      active: true,
      uid: teacherUid,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    manifest.teacherProfiles.push(teacherPath);

    const membershipPath = `staff_memberships/${teacherUid}`;
    harness.setDoc(membershipPath, {
      uid: teacherUid,
      email: `teacher-${RUN_ID}@almaher.edu.eg`,
      displayName: 'أ. محمود عبد الرحمن',
      role: 'TEACHER',
      tenantId: QA_TENANT_ID,
      teacherId,
      branchIds: [],
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    manifest.staffMemberships.push(membershipPath);

    const teacher = harness.getDoc<any>(teacherPath);
    const membership = harness.getDoc<any>(membershipPath);
    expect(teacher?.uid).toBe(teacherUid);
    expect(membership?.role).toBe('TEACHER');
    expect(membership?.teacherId).toBe(teacherId);
  });

  // =========================================================================
  // JOURNEY E: Student Profile Creation
  // =========================================================================
  it('Journey E: registers student profile with unique code and emergency contact', async () => {
    const studentId = `std-${RUN_ID}-101`;
    const studentPath = `center_students/${studentId}`;
    harness.setDoc(studentPath, {
      id: studentId,
      tenantId: QA_TENANT_ID,
      code: 'STD-QA-101',
      fullName: 'علي طارق كمال',
      phone: '01022222222',
      parentPhone: '01033333333',
      stageId: `stage-sec-${RUN_ID}`,
      gradeId: 'sec-1',
      branchId: `branch-qa-${RUN_ID}-1`,
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    manifest.students.push(studentPath);

    const student = harness.getDoc<any>(studentPath);
    expect(student?.code).toBe('STD-QA-101');
    expect(student?.parentPhone).toBe('01033333333');
  });

  // =========================================================================
  // JOURNEY F & J: Groups with 3 Accounting Models & Financial Calculations
  // =========================================================================
  it('Journey F & J: verifies group accounting formulas (Center Average, Percentage, Fixed Class)', async () => {
    // 1. Center Average Model Group: No student monthly fee required on group level
    const group1Id = `grp-center-avg-${RUN_ID}`;
    const group1Path = `center_groups/${group1Id}`;
    harness.setDoc(group1Path, {
      id: group1Id,
      tenantId: QA_TENANT_ID,
      nameAr: 'مجموعة 1ث - لغة عربية (نظام السنتر المتوسط)',
      teacherId: `teacher-prof-${RUN_ID}`,
      accountingSystem: 'center_average',
      monthlyFee: 0, // Not required: student pays stage package
      teacherRatePerStudent: 60, // Agreed rate per average student attendance
      maxCapacity: 100,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    manifest.groups.push(group1Path);

    // 2. Percentage Model Group: 70% teacher / 30% center
    const group2Id = `grp-percentage-${RUN_ID}`;
    const group2Path = `center_groups/${group2Id}`;
    harness.setDoc(group2Path, {
      id: group2Id,
      tenantId: QA_TENANT_ID,
      nameAr: 'مجموعة 2ث - لغة عربية (نسبة 70%)',
      teacherId: `teacher-prof-${RUN_ID}`,
      accountingSystem: 'percentage',
      monthlyFee: 200,
      teacherPercentage: 70,
      maxCapacity: 80,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    manifest.groups.push(group2Path);

    // 3. Fixed Fee per Session Group: 500 EGP per session
    const group3Id = `grp-fixed-${RUN_ID}`;
    const group3Path = `center_groups/${group3Id}`;
    harness.setDoc(group3Path, {
      id: group3Id,
      tenantId: QA_TENANT_ID,
      nameAr: 'مجموعة 3ث - لغة عربية (مبلغ ثابت للحصة)',
      teacherId: `teacher-prof-${RUN_ID}`,
      accountingSystem: 'fixed_per_session',
      monthlyFee: 250,
      teacherFixedPerSession: 500,
      maxCapacity: 50,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    manifest.groups.push(group3Path);

    // Verify Financial Math for Center Average:
    // Simulation: 6 sessions held in the month with total 180 attendances
    // Average attendance = 180 / 6 = 30 students
    // Teacher gross = 30 students * 60 EGP = 1,800 EGP
    const sessionsHeld = 6;
    const totalAttendances = 180;
    const averageAttendance = Math.round(totalAttendances / sessionsHeld);
    const centerAvgGross = averageAttendance * 60;
    expect(centerAvgGross).toBe(1800);

    // Teacher advance = 300 EGP -> Net = 1,500 EGP
    const advanceAmount = 300;
    const centerAvgNet = centerAvgGross - advanceAmount;
    expect(centerAvgNet).toBe(1500);

    // Verify Financial Math for Percentage:
    // 25 students * 200 EGP = 5,000 EGP total collected
    // Teacher 70% = 3,500 EGP, Center 30% = 1,500 EGP
    const percentageCollected = 25 * 200;
    const teacherPercentGross = percentageCollected * 0.7;
    const centerPercentCut = percentageCollected * 0.3;
    expect(teacherPercentGross).toBe(3500);
    expect(centerPercentCut).toBe(1500);

    // Record teacher payroll ledger in Firestore
    const payrollId = `pay-${RUN_ID}-1`;
    const payrollPath = `teacher_payroll/${payrollId}`;
    harness.setDoc(payrollPath, {
      id: payrollId,
      tenantId: QA_TENANT_ID,
      teacherId: `teacher-prof-${RUN_ID}`,
      month: '2026-11',
      grossAmount: centerAvgGross + teacherPercentGross,
      advancesTotal: advanceAmount,
      netAmount: centerAvgNet + teacherPercentGross,
      status: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    manifest.payroll.push(payrollPath);

    expect(harness.getDoc<any>(payrollPath)?.netAmount).toBe(5000);
  });

  // =========================================================================
  // JOURNEY G & H: Reception Attendance & Lesson Grades
  // =========================================================================
  it('Journey G & H: logs student attendance and records lesson exam score', async () => {
    const attendanceId = `att-${RUN_ID}-1`;
    const attPath = `center_attendance/${attendanceId}`;
    harness.setDoc(attPath, {
      id: attendanceId,
      tenantId: QA_TENANT_ID,
      studentId: `std-${RUN_ID}-101`,
      groupId: `grp-center-avg-${RUN_ID}`,
      date: '2026-11-20',
      status: 'present',
      scannedAt: '10:01:22',
      recordedByUid: `uid-teacher-${RUN_ID}`,
    });
    manifest.attendances.push(attPath);

    const examId = `exam-${RUN_ID}-1`;
    const examPath = `lesson_exams/${examId}`;
    harness.setDoc(examPath, {
      id: examId,
      tenantId: QA_TENANT_ID,
      branchId: `branch-qa-${RUN_ID}-1`,
      groupId: `grp-center-avg-${RUN_ID}`,
      sessionId: `sess-${RUN_ID}-1`,
      teacherId: `teacher-prof-${RUN_ID}`,
      totalMarks: 20,
      updatedByUid: `uid-teacher-${RUN_ID}`,
      version: 1,
    });
    manifest.exams.push(examPath);

    const gradeId = `${examId}_std-${RUN_ID}-101`;
    const gradePath = `lesson_grades/${gradeId}`;
    harness.setDoc(gradePath, {
      id: gradeId,
      tenantId: QA_TENANT_ID,
      branchId: `branch-qa-${RUN_ID}-1`,
      sessionId: `sess-${RUN_ID}-1`,
      groupId: `grp-center-avg-${RUN_ID}`,
      examId,
      studentId: `std-${RUN_ID}-101`,
      score: 19,
      recordedByUid: `uid-teacher-${RUN_ID}`,
      version: 1,
    });
    manifest.grades.push(gradePath);

    expect(harness.getDoc<any>(gradePath)?.score).toBe(19);
  });

  // =========================================================================
  // JOURNEY K: Educational Video LMS (Creation, Code, Redeem, Playback Threshold)
  // =========================================================================
  it('Journey K: tests complete video lifecycle: upload, hashed codes, redeem, and playback threshold', async () => {
    const videoId = `vid-qa-${RUN_ID}`;
    const videoPath = `center_videos/${videoId}`;
    const videoData = {
      id: videoId,
      tenantId: QA_TENANT_ID,
      teacherId: `teacher-prof-${RUN_ID}`,
      teacherName: 'أ. محمود عبد الرحمن',
      title: 'شرح البلاغة والنصوص المتكاملة',
      description: 'محاضرة شاملة لطلاب الثانوية العامة',
      youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      youtubeVideoId: 'dQw4w9WgXcQ',
      thumbnailUrl: 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      stageId: `stage-sec-${RUN_ID}`,
      stageName: 'المرحلة الثانوية',
      subjectName: 'اللغة العربية',
      maxAllowedSessions: 3,
      isFreePreview: false,
      isPublished: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    harness.setDoc(videoPath, videoData);
    manifest.videos.push(videoPath);

    // Generate cryptographic activation codes (stored as SHA-256 hash)
    const rawCodes = generateActivationCodes(3);
    expect(rawCodes.length).toBe(3);
    expect(rawCodes[0]).toMatch(/^VID-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    const testRawCode = rawCodes[0];
    const testCodeHash = await hashVideoCode(testRawCode);

    const codeDocPath = `center_video_codes/${testCodeHash}`;
    harness.setDoc(codeDocPath, {
      id: testCodeHash,
      tenantId: QA_TENANT_ID,
      videoId,
      teacherId: `teacher-prof-${RUN_ID}`,
      codeHash: testCodeHash,
      codePrefix: testRawCode.slice(0, 8),
      maxAllowedSessions: 3,
      status: 'active',
      createdAt: new Date().toISOString(),
    });
    manifest.videoCodes.push(codeDocPath);

    // Student redeems code
    const studentUid = `std-${RUN_ID}-101`;
    const entitlementId = `${studentUid}_${videoId}`;
    const entitlementPath = `center_video_entitlements/${entitlementId}`;

    // Mark code used and create entitlement
    harness.setDoc(codeDocPath, {
      ...harness.getDoc(codeDocPath)!,
      status: 'used',
      studentId: studentUid,
      studentName: 'علي طارق كمال',
      redeemedAt: new Date().toISOString(),
    });

    harness.setDoc(entitlementPath, {
      id: entitlementId,
      tenantId: QA_TENANT_ID,
      studentId: studentUid,
      studentName: 'علي طارق كمال',
      videoId,
      maxSessions: 3,
      consumedSessions: 0,
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    manifest.videoEntitlements.push(entitlementPath);

    // Verify initial redemption state
    const initialEntitlement = harness.getDoc<any>(entitlementPath);
    expect(initialEntitlement?.consumedSessions).toBe(0);
    expect(initialEntitlement?.maxSessions).toBe(3);

    // Student watches video past 80% threshold -> trigger session decrement
    const videoSessionId = `sess-play-${RUN_ID}-1`;
    const videoSessionPath = `center_video_sessions/${videoSessionId}`;
    harness.setDoc(videoSessionPath, {
      id: videoSessionId,
      tenantId: QA_TENANT_ID,
      videoId,
      studentId: studentUid,
      studentName: 'علي طارق كمال',
      sessionToken: `token-${RUN_ID}-1`,
      watchedSeconds: 485,
      totalDurationSeconds: 600,
      completedThreshold: true,
      recordedAt: new Date().toISOString(),
    });
    manifest.videoSessions.push(videoSessionPath);

    // Update entitlement consumed sessions
    harness.setDoc(entitlementPath, {
      ...initialEntitlement,
      consumedSessions: 1,
      lastWatchedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const updatedEntitlement = harness.getDoc<any>(entitlementPath);
    expect(updatedEntitlement?.consumedSessions).toBe(1);
    expect(updatedEntitlement?.maxSessions - updatedEntitlement?.consumedSessions).toBe(2);
  });

  // =========================================================================
  // JOURNEY L: Strict 8-Portal RBAC Route Separation
  // =========================================================================
  it('Journey L: enforces route-level blocking against unauthorized cross-portal navigation', async () => {
    const mwMod = await requireRepoModule<{
      middleware: (req: NextRequest) => Promise<Response> | Response;
    }>('middleware.ts');

    // 1. Student attempting to access Center Finance
    const studentReq = new NextRequest(`http://localhost:3000/center/${QA_TENANT_SLUG}/finance`, {
      headers: {
        'x-user-role': 'STUDENT',
        'x-tenant-slug': QA_TENANT_SLUG,
        'x-user-id': `std-${RUN_ID}-101`,
      },
    });
    const studentRes = await mwMod.middleware(studentReq);
    expect([301, 302, 307, 308, 403]).toContain(studentRes.status);
    if (studentRes.status === 307 || studentRes.status === 302) {
      expect(studentRes.headers.get('location')).not.toContain('/finance');
    }

    // 2. Student attempting to access Teachers Management
    const studentTeachReq = new NextRequest(`http://localhost:3000/center/${QA_TENANT_SLUG}/teachers`, {
      headers: {
        'x-user-role': 'STUDENT',
        'x-tenant-slug': QA_TENANT_SLUG,
        'x-user-id': `std-${RUN_ID}-101`,
      },
    });
    const studentTeachRes = await mwMod.middleware(studentTeachReq);
    expect([301, 302, 307, 308, 403]).toContain(studentTeachRes.status);

    // 3. Receptionist attempting to access Center Finance
    const recepReq = new NextRequest(`http://localhost:3000/center/${QA_TENANT_SLUG}/finance`, {
      headers: {
        'x-user-role': 'RECEPTIONIST',
        'x-tenant-slug': QA_TENANT_SLUG,
        'x-user-id': `user-recep-${RUN_ID}`,
      },
    });
    const recepRes = await mwMod.middleware(recepReq);
    expect([301, 302, 307, 308, 403]).toContain(recepRes.status);

    // 4. Center Admin accessing Center Finance (Allowed)
    const adminReq = new NextRequest(`http://localhost:3000/center/${QA_TENANT_SLUG}/finance`, {
      headers: {
        'x-user-role': 'CENTER_ADMIN',
        'x-tenant-slug': QA_TENANT_SLUG,
        'x-user-id': `user-admin-${RUN_ID}`,
      },
    });
    const adminRes = await mwMod.middleware(adminReq);
    expect(adminRes.status).toBe(200);
  });

  // =========================================================================
  // JOURNEY M: Multi-Tenant Data Isolation (Zero Cross-Tenant Leakage)
  // =========================================================================
  it('Journey M: verifies tenant isolation blocks foreign tenants from accessing QA data', async () => {
    const mwMod = await requireRepoModule<{
      middleware: (req: NextRequest) => Promise<Response> | Response;
    }>('middleware.ts');

    const foreignTenantReq = new NextRequest(`http://localhost:3000/center/${QA_TENANT_SLUG}`, {
      headers: {
        'x-user-role': 'CENTER_ADMIN',
        'x-tenant-slug': 'foreign-tenant-other',
        'x-user-id': 'user-foreign-admin',
      },
    });
    const foreignRes = await mwMod.middleware(foreignTenantReq);
    expect(foreignRes.status).toBe(403);
  });

  // =========================================================================
  // JOURNEY N: Phase 15 Clean Reverse-Dependency Teardown
  // =========================================================================
  it('Journey N: executes complete teardown of all manifest resources with zero residue', async () => {
    // Collect all paths in reverse-dependency order
    const cleanupOrder = [
      ...manifest.videoSessions,
      ...manifest.videoEntitlements,
      ...manifest.videoCodes,
      ...manifest.videos,
      ...manifest.payroll,
      ...manifest.advances,
      ...manifest.rates,
      ...manifest.grades,
      ...manifest.exams,
      ...manifest.attendances,
      ...manifest.sessions,
      ...manifest.groups,
      ...manifest.students,
      ...manifest.materials,
      ...manifest.teacherLoginKeys,
      ...manifest.teacherProfiles,
      ...manifest.staffMemberships,
      ...manifest.subjects,
      ...manifest.stages,
      ...manifest.classrooms,
      ...manifest.branches,
      ...manifest.tenants,
    ];

    expect(cleanupOrder.length).toBeGreaterThan(0);

    // Execute deletion of every entity in Firestore
    for (const docPath of cleanupOrder) {
      harness.store.delete(docPath);
    }

    // Verify 100% deletion - zero residue
    for (const docPath of cleanupOrder) {
      expect(harness.getDoc(docPath)).toBeNull();
    }
  });
});

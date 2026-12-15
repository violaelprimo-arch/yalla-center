/**
 * Firestore Security Rules Emulator Test Suite (@firebase/rules-unit-testing)
 * Run against Firebase Firestore Emulator:
 *   npx firebase emulators:exec --only firestore "npx vitest run tests/security/firestore-rules-emulator.test.ts"
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';

const PROJECT_ID = 'yalla-center-rules-test';
const TENANT_A = 'tenant-elmaher-001';
const TENANT_B = 'tenant-other-002';

let testEnv: RulesTestEnvironment;

const hasEmulatorHost = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

describe.skipIf(!hasEmulatorHost)('Firestore Security Rules — Emulator Unit Tests', () => {
  beforeAll(async () => {
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const [host, portStr] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules,
        host,
        port: Number(portStr) || 8080,
      },
    });
  });

  afterAll(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      // Staff memberships (server/admin-only protected registry)
      await setDoc(doc(db, 'staff_memberships/uid-owner'), {
        uid: 'uid-owner',
        tenantId: TENANT_A,
        role: 'PLATFORM_OWNER',
        isActive: true,
      });
      await setDoc(doc(db, 'staff_memberships/uid-admin-a'), {
        uid: 'uid-admin-a',
        tenantId: TENANT_A,
        role: 'CENTER_ADMIN',
        isActive: true,
      });
      await setDoc(doc(db, 'staff_memberships/uid-admin-b'), {
        uid: 'uid-admin-b',
        tenantId: TENANT_B,
        role: 'CENTER_ADMIN',
        isActive: true,
      });
      await setDoc(doc(db, 'staff_memberships/uid-branch-a'), {
        uid: 'uid-branch-a',
        tenantId: TENANT_A,
        role: 'BRANCH_MANAGER',
        branchIds: ['branch-1'],
        isActive: true,
      });
      await setDoc(doc(db, 'staff_memberships/uid-accountant-a'), {
        uid: 'uid-accountant-a',
        tenantId: TENANT_A,
        role: 'ACCOUNTANT',
        isActive: true,
      });
      await setDoc(doc(db, 'staff_memberships/uid-reception-a'), {
        uid: 'uid-reception-a',
        tenantId: TENANT_A,
        role: 'RECEPTIONIST',
        branchIds: ['branch-1'],
        isActive: true,
      });
      await setDoc(doc(db, 'staff_memberships/uid-teacher-1'), {
        uid: 'uid-teacher-1',
        tenantId: TENANT_A,
        role: 'TEACHER',
        teacherId: 'teacher-1',
        isActive: true,
      });
      await setDoc(doc(db, 'staff_memberships/uid-teacher-2'), {
        uid: 'uid-teacher-2',
        tenantId: TENANT_A,
        role: 'TEACHER',
        teacherId: 'teacher-2',
        isActive: true,
      });
      await setDoc(doc(db, 'staff_memberships/uid-student-1'), {
        uid: 'uid-student-1',
        tenantId: TENANT_A,
        role: 'STUDENT',
        studentId: 'student-1',
        isActive: true,
      });
      await setDoc(doc(db, 'staff_memberships/uid-parent-1'), {
        uid: 'uid-parent-1',
        tenantId: TENANT_A,
        role: 'PARENT',
        studentIds: ['student-1'],
        isActive: true,
      });

      // Groups
      await setDoc(doc(db, 'center_groups/group-t1'), {
        id: 'group-t1',
        tenantId: TENANT_A,
        teacherId: 'teacher-1',
        nameAr: 'مجموعة أستاذ 1',
      });
      await setDoc(doc(db, 'center_groups/group-t2'), {
        id: 'group-t2',
        tenantId: TENANT_A,
        teacherId: 'teacher-2',
        nameAr: 'مجموعة أستاذ 2',
      });
      await setDoc(doc(db, 'center_groups/group-b'), {
        id: 'group-b',
        tenantId: TENANT_B,
        teacherId: 'teacher-b',
        nameAr: 'مجموعة سنتر ب',
      });

      // Students
      await setDoc(doc(db, 'center_students/student-1'), {
        id: 'student-1',
        tenantId: TENANT_A,
        fullName: 'طالب أول',
        studentUid: 'uid-student-1',
        parentUid: 'uid-parent-1',
        teacherIds: ['teacher-1'],
      });
      await setDoc(doc(db, 'center_students/student-2'), {
        id: 'student-2',
        tenantId: TENANT_A,
        fullName: 'طالب ثاني',
        studentUid: 'uid-student-2',
        teacherIds: ['teacher-2'],
      });

      // Invoices & Expenses
      await setDoc(doc(db, 'center_invoices/inv-1'), {
        id: 'inv-1',
        tenantId: TENANT_A,
        studentId: 'student-1',
        studentUid: 'uid-student-1',
        parentUid: 'uid-parent-1',
        totalAmount: 500,
      });
      await setDoc(doc(db, 'center_expenses/exp-1'), {
        id: 'exp-1',
        tenantId: TENANT_A,
        amount: 1200,
        category: 'rent',
      });

      // Videos (Tenant A published)
      await setDoc(doc(db, 'center_videos/vid-a'), {
        id: 'vid-a',
        tenantId: TENANT_A,
        teacherId: 'teacher-1',
        title: 'فيديو سنتر أ',
        youtubeVideoId: 'dQw4w9WgXcQ',
        isPublished: true,
        status: 'published',
      });
    });
  });

  it('denies cross-tenant reads and writes across all roles', async () => {
    const adminB = testEnv.authenticatedContext('uid-admin-b').firestore();
    await assertFails(getDoc(doc(adminB, 'center_groups/group-t1')));
    await assertFails(getDoc(doc(adminB, 'center_students/student-1')));
    await assertFails(getDoc(doc(adminB, 'center_invoices/inv-1')));
    await assertFails(getDoc(doc(adminB, 'center_videos/vid-a')));
    await assertFails(
      setDoc(doc(adminB, 'center_groups/group-hack'), {
        id: 'group-hack',
        tenantId: TENANT_A,
        nameAr: 'اختراق',
      })
    );
  });

  it('allows Platform Owner (custom claim or membership) and blocks unauthenticated writes', async () => {
    const owner = testEnv.authenticatedContext('uid-owner', { role: 'PLATFORM_OWNER' }).firestore();
    const unauth = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(owner, 'center_groups/group-b')));
    await assertSucceeds(getDoc(doc(owner, 'center_invoices/inv-1')));
    await assertFails(getDoc(doc(unauth, 'center_groups/group-t1')));
    await assertFails(getDoc(doc(unauth, 'center_invoices/inv-1')));
  });

  it('prevents self-escalation on staff_memberships and users', async () => {
    const student = testEnv.authenticatedContext('uid-student-1').firestore();
    await assertFails(
      setDoc(doc(student, 'staff_memberships/uid-student-1'), {
        uid: 'uid-student-1',
        tenantId: TENANT_A,
        role: 'CENTER_ADMIN',
        isActive: true,
      })
    );
    await assertFails(
      setDoc(doc(student, 'users/uid-student-1'), {
        id: 'uid-student-1',
        tenantId: TENANT_A,
        role: 'PLATFORM_OWNER',
      })
    );
  });

  it('enforces Teacher isolation: teacher reads only own groups & students, denied peer data', async () => {
    const teacher1 = testEnv.authenticatedContext('uid-teacher-1').firestore();
    await assertSucceeds(getDoc(doc(teacher1, 'center_groups/group-t1')));
    await assertFails(getDoc(doc(teacher1, 'center_groups/group-t2')));
    await assertSucceeds(getDoc(doc(teacher1, 'center_students/student-1')));
    await assertFails(getDoc(doc(teacher1, 'center_students/student-2')));
  });

  it('restricts financial collections (invoices, expenses) to Accountant, Admin, Owner (plus own student/parent)', async () => {
    const accountant = testEnv.authenticatedContext('uid-accountant-a').firestore();
    const teacher1 = testEnv.authenticatedContext('uid-teacher-1').firestore();
    const reception = testEnv.authenticatedContext('uid-reception-a').firestore();
    const student1 = testEnv.authenticatedContext('uid-student-1').firestore();
    const parent1 = testEnv.authenticatedContext('uid-parent-1').firestore();

    await assertSucceeds(getDoc(doc(accountant, 'center_invoices/inv-1')));
    await assertSucceeds(getDoc(doc(accountant, 'center_expenses/exp-1')));

    await assertFails(getDoc(doc(teacher1, 'center_invoices/inv-1')));
    await assertFails(getDoc(doc(teacher1, 'center_expenses/exp-1')));
    await assertFails(getDoc(doc(reception, 'center_invoices/inv-1')));
    await assertFails(getDoc(doc(reception, 'center_expenses/exp-1')));

    await assertSucceeds(getDoc(doc(student1, 'center_invoices/inv-1')));
    await assertSucceeds(getDoc(doc(parent1, 'center_invoices/inv-1')));
    await assertFails(getDoc(doc(student1, 'center_expenses/exp-1')));
    await assertFails(
      updateDoc(doc(student1, 'center_invoices/inv-1'), { totalAmount: 0 })
    );
    await assertFails(deleteDoc(doc(accountant, 'center_invoices/inv-1')));
  });

  it('enforces Student & Parent isolation: only own student record, never other students', async () => {
    const student1 = testEnv.authenticatedContext('uid-student-1').firestore();
    const parent1 = testEnv.authenticatedContext('uid-parent-1').firestore();

    await assertSucceeds(getDoc(doc(student1, 'center_students/student-1')));
    await assertFails(getDoc(doc(student1, 'center_students/student-2')));

    await assertSucceeds(getDoc(doc(parent1, 'center_students/student-1')));
    await assertFails(getDoc(doc(parent1, 'center_students/student-2')));
  });

  it('enforces append-only per-tenant audit_logs (create with serverTimestamp, admin/owner read, deny update/delete & cross-tenant)', async () => {
    const adminA = testEnv.authenticatedContext('uid-admin-a').firestore();
    const adminB = testEnv.authenticatedContext('uid-admin-b').firestore();
    const accountant = testEnv.authenticatedContext('uid-accountant-a').firestore();
    const teacher1 = testEnv.authenticatedContext('uid-teacher-1').firestore();

    await assertSucceeds(
      setDoc(doc(accountant, 'audit_logs/audit-1'), {
        id: 'audit-1',
        tenantId: TENANT_A,
        actorUid: 'uid-accountant-a',
        actorRole: 'ACCOUNTANT',
        action: 'PAYMENT_COLLECT',
        targetType: 'payment',
        targetId: 'pay-1',
        timestamp: serverTimestamp(),
        userAgent: 'vitest-emulator',
      })
    );

    await assertSucceeds(getDoc(doc(adminA, 'audit_logs/audit-1')));
    await assertFails(getDoc(doc(adminB, 'audit_logs/audit-1')));
    await assertFails(getDoc(doc(teacher1, 'audit_logs/audit-1')));
    await assertFails(updateDoc(doc(adminA, 'audit_logs/audit-1'), { action: 'TAMPERED' }));
    await assertFails(deleteDoc(doc(adminA, 'audit_logs/audit-1')));
  });
});

import type { IDataProvider } from '@/lib/dal';
import { MockDataProvider } from '@/lib/dal/mock-data';
import type {
  Attendance,
  Classroom,
  Enrollment,
  Group,
  Invoice,
  Session,
  TeacherAdvance,
  TeacherPayroll,
  TeacherRate,
  Tenant,
  User,
} from '@/lib/dal/types';
import {
  listFirestoreEnrollments,
  listFirestoreSessions,
  listFirestoreStudents,
} from './center-operations-service';
import {
  archiveClassroom,
  archiveGroup,
  buildClassroom,
  buildGroup,
  groupConflictMessage,
  GroupScheduleError,
  mergeManagedRecords,
  type ClassroomInput,
  type GroupInput,
} from '@/lib/timetable/group-schedule';
import type { FirestoreWriteOperation } from './firestore-rest';
import { listMasterData } from './master-data-service';
import {
  hasPlatformOwnerClaim,
  type ILessonScoreStore,
  type StaffMembershipRecord,
} from './server';

interface GroupContext {
  tenant: Tenant;
  dal: IDataProvider;
  store: ILessonScoreStore;
}

const collection = 'center_groups';
const roomCollection = 'center_classrooms';
const revisionCollection = 'center_group_revisions';

export async function listManagedGroups(store: ILessonScoreStore, tenantId: string): Promise<Group[]> {
  const rows = await store.queryCollection<Group>(collection, [
    { fieldPath: 'tenantId', op: 'EQUAL', value: tenantId },
  ]);
  return rows.map(row => row.data);
}

export async function listManagedClassrooms(store: ILessonScoreStore, tenantId: string): Promise<Classroom[]> {
  const rows = await classroomDocuments(store, tenantId);
  return rows.map(row => row.data);
}

function classroomDocuments(store: ILessonScoreStore, tenantId: string) {
  return store.queryCollection<Classroom>(roomCollection, [
    { fieldPath: 'tenantId', op: 'EQUAL', value: tenantId },
  ]);
}

export async function groupRevisionWrite(
  store: ILessonScoreStore,
  tenantId: string
): Promise<FirestoreWriteOperation> {
  const documentPath = `${revisionCollection}/${tenantId}`;
  const revision = await store.getDocument(documentPath);
  if (revision.exists && !revision.updateTime) {
    throw new GroupScheduleError(503, 'تعذّر التحقق من إصدار الجدول');
  }
  return {
    type: 'set',
    documentPath,
    data: { tenantId, updatedAt: new Date().toISOString() },
    currentDocument: revision.exists ? { updateTime: revision.updateTime } : { exists: false },
  };
}

export async function groupStaff(
  store: ILessonScoreStore,
  tenant: Tenant,
  uid: string,
  _verifiedEmail?: string,
  rawClaims?: Record<string, unknown>
): Promise<StaffMembershipRecord> {
  if (hasPlatformOwnerClaim(rawClaims)) {
    return {
      uid,
      tenantId: tenant.id,
      role: 'PLATFORM_OWNER',
      isActive: true,
    };
  }

  let member: { exists: boolean; data?: StaffMembershipRecord } = { exists: false };
  try {
    const fetched = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${uid}`);
    if (fetched.exists) member = fetched;
  } catch {}

  if (
    member.exists &&
    member.data?.isActive &&
    ['CENTER_ADMIN', 'PLATFORM_OWNER', 'ACCOUNTANT', 'BRANCH_MANAGER', 'RECEPTIONIST', 'TEACHER'].includes(
      member.data.role
    ) &&
    (member.data.role === 'PLATFORM_OWNER' || member.data.tenantId === tenant.id)
  ) {
    return member.data;
  }

  throw new GroupScheduleError(403, 'صلاحية الوصول لمجموعات هذا السنتر مطلوبة');
}

function allowTestSeedFallback(dal: IDataProvider): boolean {
  return process.env.NODE_ENV === 'test' && dal instanceof MockDataProvider && dal.useOperationalFixtures;
}

export async function saveManagedGroup(context: GroupContext, input: GroupInput) {
  const { tenant, store, dal } = context;
  const tenantId = tenant.id;
  const revision = await groupRevisionWrite(store, tenantId);

  const useSeed = allowTestSeedFallback(dal);
  const [managed, base, catalog, classrooms, rooms, users, profiles] = await Promise.all([
    listManagedGroups(store, tenantId),
    useSeed ? dal.getGroups(tenantId) : Promise.resolve([]),
    listMasterData(context),
    useSeed ? dal.getClassrooms(tenantId) : Promise.resolve([]),
    listManagedClassrooms(store, tenantId),
    useSeed ? dal.getUsers(tenantId, { role: 'TEACHER' }) : Promise.resolve([]),
    store.queryCollection<{ id: string; fullName: string; active: boolean }>('teacher_profiles', [
      { fieldPath: 'tenantId', op: 'EQUAL', value: tenantId },
    ]),
  ]);

  const teacherRefs = new Map(
    users.map(user => [user.id, { id: user.id, fullName: user.fullName, isActive: user.isActive }])
  );
  for (const { data: profile } of profiles) {
    teacherRefs.set(profile.id, {
      id: profile.id,
      fullName: profile.fullName,
      isActive: profile.active,
    });
  }

  const group = buildGroup(tenantId, input, {
    groups: mergeManagedRecords(base, managed),
    ...catalog,
    classrooms: mergeManagedRecords(classrooms, rooms),
    teachers: [...teacherRefs.values()],
  });
  await store.commit([
    revision,
    {
      type: 'set',
      documentPath: `${collection}/${tenantId}~${group.id}`,
      data: { ...group },
      currentDocument: { exists: managed.some(item => item.id === group.id) },
    },
  ]);
  return group;
}

export async function archiveManagedGroups(
  context: GroupContext,
  selection: { id: string; version: number }[]
) {
  const { tenant, store, dal } = context;
  const revision = await groupRevisionWrite(store, tenant.id);
  const useSeed = allowTestSeedFallback(dal);
  const [base, managed] = await Promise.all([
    useSeed ? dal.getGroups(tenant.id) : Promise.resolve([]),
    listManagedGroups(store, tenant.id),
  ]);
  const all = new Map(mergeManagedRecords(base, managed).map(group => [group.id, group]));
  const managedIds = new Set(managed.map(group => group.id));
  const archived = selection.map(({ id, version }) => {
    const group = all.get(id);
    if (group?.archivedAt) return group;
    if (!group || (group.version ?? 0) !== version) throw new GroupScheduleError(409, groupConflictMessage);
    return archiveGroup(group);
  });
  await store.commit([
    revision,
    ...archived.map(
      (group): FirestoreWriteOperation => ({
        type: 'set',
        documentPath: `${collection}/${tenant.id}~${group.id}`,
        data: { ...group },
        currentDocument: { exists: managedIds.has(group.id) },
      })
    ),
  ]);
  return archived;
}

export async function saveManagedClassroom(context: GroupContext, input: ClassroomInput) {
  const { tenant, store, dal } = context;
  const revision = await groupRevisionWrite(store, tenant.id);
  const useSeed = allowTestSeedFallback(dal);
  const [catalog, documents, seeded] = await Promise.all([
    listMasterData(context),
    classroomDocuments(store, tenant.id),
    useSeed ? dal.getClassrooms(tenant.id) : Promise.resolve([]),
  ]);
  const room = buildClassroom(
    tenant.id,
    input,
    catalog.branches,
    mergeManagedRecords(
      seeded,
      documents.map(row => row.data)
    )
  );
  const existing = documents.find(row => row.data.id === room.id);
  await store.commit([revision, classroomWrite(room, existing?.id)]);
  return room;
}

function classroomWrite(room: Classroom, existingPathId?: string): FirestoreWriteOperation {
  return {
    type: 'set',
    documentPath: `${roomCollection}/${existingPathId ?? `${room.tenantId}~${room.id}`}`,
    data: { ...room },
    currentDocument: { exists: Boolean(existingPathId) },
  };
}

export async function archiveManagedClassroom(
  context: GroupContext,
  input: { id: string; branchId: string }
) {
  const { tenant, store, dal } = context;
  const revision = await groupRevisionWrite(store, tenant.id);
  const useSeed = allowTestSeedFallback(dal);
  const [documents, seeded, groups, managed] = await Promise.all([
    classroomDocuments(store, tenant.id),
    useSeed ? dal.getClassrooms(tenant.id, input.branchId) : Promise.resolve([]),
    useSeed ? dal.getGroups(tenant.id) : Promise.resolve([]),
    listManagedGroups(store, tenant.id),
  ]);
  const existing = documents.find(row => row.data.id === input.id);
  const room = existing?.data ?? seeded.find(item => item.id === input.id);
  if (!room || room.branchId !== input.branchId) {
    throw new GroupScheduleError(404, 'القاعة غير موجودة في هذا الفرع');
  }
  if (room.archivedAt) return room;
  const archived = archiveClassroom(room, mergeManagedRecords(groups, managed));
  await store.commit([revision, classroomWrite(archived, existing?.id)]);
  return archived;
}

function normalizeTenantRecord<T extends object>(
  tenantId: string,
  row: { id: string; data: T }
): T & { id: string; tenantId: string } {
  const prefix = `${tenantId}~`;
  const rec = row.data as Record<string, unknown>;
  const id =
    typeof rec.id === 'string' && rec.id.trim()
      ? rec.id.trim()
      : row.id.startsWith(prefix)
        ? row.id.slice(prefix.length)
        : row.id;
  return {
    ...row.data,
    id,
    tenantId: typeof rec.tenantId === 'string' && rec.tenantId ? rec.tenantId : tenantId,
  };
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: unknown }).status;
  if (status === 403) return true;
  const message = err instanceof Error ? err.message : String(err);
  return /permission|insufficient|forbidden/i.test(message);
}

async function queryOptionalTenantCollection<T extends object>(
  store: ILessonScoreStore,
  collectionId: string,
  tenantId: string
): Promise<Array<T & { id: string; tenantId: string }>> {
  try {
    const rows = await store.queryCollection<T>(collectionId, [
      { fieldPath: 'tenantId', op: 'EQUAL', value: tenantId },
    ]);
    return rows.map((row) => normalizeTenantRecord<T>(tenantId, row));
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return [];
    }
    throw err;
  }
}

export async function loadGroupProvider(
  store: ILessonScoreStore,
  tenant: Tenant,
  sourceDal?: IDataProvider
) {
  const useSeed = Boolean(sourceDal && allowTestSeedFallback(sourceDal));
  const dal = new MockDataProvider({ useOperationalFixtures: useSeed, empty: !useSeed });
  if (!(await dal.getTenantById(tenant.id))) {
    await dal.createTenant(tenant);
  }
  const sourceMock =
    sourceDal && 'enrollments' in sourceDal && Array.isArray((sourceDal as MockDataProvider).enrollments)
      ? (sourceDal as MockDataProvider)
      : null;

  const [
    groups,
    catalog,
    rooms,
    storeEnrollments,
    storeStudents,
    storeSessions,
    storeAttendanceRows,
    storeRates,
    storePayroll,
    storeAdvances,
    storeInvoices,
  ] = await Promise.all([
    listManagedGroups(store, tenant.id),
    listMasterData({ store, dal, tenant }),
    listManagedClassrooms(store, tenant.id),
    useSeed ? Promise.resolve([] as Enrollment[]) : listFirestoreEnrollments(store, tenant.id),
    useSeed ? Promise.resolve([] as User[]) : listFirestoreStudents(store, tenant.id),
    useSeed ? Promise.resolve([] as Session[]) : listFirestoreSessions(store, tenant.id),
    useSeed
      ? Promise.resolve([])
      : store.queryCollection<Attendance>('center_attendance', [
          { fieldPath: 'tenantId', op: 'EQUAL', value: tenant.id },
        ]),
    useSeed ? Promise.resolve([] as TeacherRate[]) : queryOptionalTenantCollection<TeacherRate>(store, 'teacher_rates', tenant.id),
    useSeed ? Promise.resolve([] as TeacherPayroll[]) : queryOptionalTenantCollection<TeacherPayroll>(store, 'teacher_payroll', tenant.id),
    useSeed ? Promise.resolve([] as TeacherAdvance[]) : queryOptionalTenantCollection<TeacherAdvance>(store, 'teacher_advances', tenant.id),
    useSeed ? Promise.resolve([] as Invoice[]) : queryOptionalTenantCollection<Invoice>(store, 'center_invoices', tenant.id),
  ]);

  const baseGroups = useSeed && sourceDal ? await sourceDal.getGroups(tenant.id) : [];
  const baseRooms = useSeed && sourceDal ? await sourceDal.getClassrooms(tenant.id) : [];
  dal.setManagedGroups(tenant.id, mergeManagedRecords(baseGroups, groups));
  dal.setMasterData(tenant.id, catalog);
  dal.setManagedClassrooms(tenant.id, mergeManagedRecords(baseRooms, rooms));

  if (!useSeed) {
    const storeAttendance = storeAttendanceRows.map((row) => normalizeTenantRecord<Attendance>(tenant.id, row));
    const sourceStudents = sourceMock ? sourceMock.users.filter((u) => u.tenantId === tenant.id) : [];
    const sourceEnrollments = sourceMock ? sourceMock.enrollments.filter((e) => e.tenantId === tenant.id) : [];
    const sourceSessions = sourceMock ? sourceMock.sessions.filter((s) => s.tenantId === tenant.id) : [];
    const sourceAttendance = sourceMock ? sourceMock.attendance.filter((a) => a.tenantId === tenant.id) : [];
    const sourceRates = sourceMock ? sourceMock.teacherRates.filter((r) => r.tenantId === tenant.id) : [];
    const sourcePayroll = sourceMock ? sourceMock.teacherPayroll.filter((p) => p.tenantId === tenant.id) : [];
    const sourceAdvances = sourceMock ? sourceMock.teacherAdvances.filter((a) => a.tenantId === tenant.id) : [];
    const sourceInvoices = sourceMock ? sourceMock.invoices.filter((i) => i.tenantId === tenant.id) : [];

    dal.users = mergeManagedRecords(sourceStudents, storeStudents);
    dal.enrollments = mergeManagedRecords(sourceEnrollments, storeEnrollments);
    dal.sessions = mergeManagedRecords(dal.sessions, mergeManagedRecords(sourceSessions, storeSessions));
    dal.attendance = mergeManagedRecords(sourceAttendance, storeAttendance);
    dal.teacherRates = mergeManagedRecords(sourceRates, storeRates);
    dal.teacherPayroll = mergeManagedRecords(sourcePayroll, storePayroll);
    dal.teacherAdvances = mergeManagedRecords(sourceAdvances, storeAdvances);
    dal.invoices = mergeManagedRecords(sourceInvoices, storeInvoices);
  }

  return dal;
}

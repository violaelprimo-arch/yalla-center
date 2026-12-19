import type { IDataProvider } from '@/lib/dal';
import { cairoClock } from '@/lib/attendance/reception';
import type { MasterData } from '@/lib/dal/master-data';
import type { Attendance, Classroom, Enrollment, Group, Session, Tenant, User } from '@/lib/dal/types';
import { getStageNameArabic } from '@/lib/materials/taxonomy';
import { recurringSessions, shiftDate, weeklySlots } from '@/lib/timetable/group-schedule';
import {
  canUseTeacherTab,
  FORBIDDEN_TEACHER_SELF_FIELDS,
  invalidTeacherLevel,
  normalizeTeacherProfile,
  teacherPasswordEmail,
  teacherSelfProfileSchema,
  teacherUsernameChangeSchema,
  type ExtraSessionRequest,
  type TeacherInput,
  type TeacherLogin,
  type TeacherProfile,
} from '@/lib/teachers/profile';
import type { FirestoreWriteOperation } from './firestore-rest';
import { listMasterData } from './master-data-service';
import {
  createServerFirestoreStore,
  FirebaseAuthError,
  getFirebaseApiKey,
  getFirebaseProjectId,
  getServiceAccountAccessToken,
  hasPlatformOwnerClaim,
  type ILessonScoreStore,
  type StaffMembershipRecord,
  type VerifiedFirebaseToken,
} from './server';

export class TeacherServiceError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

interface LoginLink {
  teacherId: string;
  tenantId: string;
  uid: string | null;
}

interface TeacherServiceContext {
  tenant: Tenant;
  store: ILessonScoreStore;
  dal: IDataProvider;
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

function profilePath(tenantId: string, id: string) {
  return `teacher_profiles/${tenantId}~${id}`;
}

function loginEmail(tenant: Tenant, login: TeacherLogin) {
  return login.mode === 'username' ? teacherPasswordEmail(tenant.slug, login.username) : login.email;
}

async function loginPath(tenant: Tenant, mode: TeacherLogin['mode'], email: string) {
  return `teacher_login_keys/${await digest(JSON.stringify([tenant.id, mode, email]))}`;
}

export async function assertTeacherManager(
  store: ILessonScoreStore,
  uid: string,
  tenantId: string,
  financeRead = false,
  _verifiedEmail?: string,
  rawClaims?: Record<string, unknown>
) {
  if (hasPlatformOwnerClaim(rawClaims)) {
    return;
  }
  const membership = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${uid}`);
  if (membership.exists && membership.data.isActive && (
    membership.data.role === 'PLATFORM_OWNER' ||
    (membership.data.tenantId === tenantId && (
      membership.data.role === 'CENTER_ADMIN' || (financeRead && membership.data.role === 'ACCOUNTANT')
    ))
  )) return;
  throw new TeacherServiceError(403, 'الصلاحية مطلوبة من إدارة هذا السنتر');
}

export async function listTeacherProfiles({ tenant, store }: TeacherServiceContext) {
  return (await store.queryCollection<TeacherProfile>('teacher_profiles', [
    { fieldPath: 'tenantId', op: 'EQUAL', value: tenant.id },
  ])).map(row => normalizeTeacherProfile(row.data));
}

export async function listExtraSessionRequests({ tenant, store }: TeacherServiceContext) {
  return (await store.queryCollection<ExtraSessionRequest>('teacher_extra_sessions', [
    { fieldPath: 'tenantId', op: 'EQUAL', value: tenant.id },
  ])).map(row => row.data).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function provisionUsernameAccount(uid: string, email: string, password: string): Promise<string> {
  const token = await getServiceAccountAccessToken(fetch, 'https://www.googleapis.com/auth/identitytoolkit').catch(() => null);
  if (token) {
    const base = `https://identitytoolkit.googleapis.com/v1/projects/${getFirebaseProjectId()}/accounts`;
    const post = (suffix: string, body: object) => fetch(base + suffix, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const created = await post('', { localId: uid, email, password });
    const result = await created.json() as { localId?: string; error?: { message?: string } };
    if (created.ok && result.localId === uid) return result.localId;

    // An earlier save may have provisioned Auth before its Firestore commit failed.
    // Recover that account only when both its deterministic UID and email match.
    if (['EMAIL_EXISTS', 'LOCAL_ID_EXISTS', 'DUPLICATE_LOCAL_ID', 'DUPLICATE_EMAIL'].includes(result.error?.message ?? '')) {
      const lookup = await post(':lookup', { localId: [uid] });
      const account = await lookup.json() as { users?: Array<{ localId: string; email?: string }> };
      if (!lookup.ok || !account.users?.some(user => user.localId === uid && user.email?.toLowerCase() === email)) {
        throw new TeacherServiceError(409, 'اسم المستخدم مستخدم بالفعل. اختر اسمًا مختلفًا');
      }
      return uid;
    }

    if (result.error?.message?.startsWith('WEAK_PASSWORD')) {
      throw new TeacherServiceError(400, 'كلمة المرور لا تستوفي سياسة Firebase للمشروع');
    }
    throw new TeacherServiceError(503, 'تعذّر إنشاء حساب المعلم في Firebase Authentication. راجع تفعيل البريد وكلمة المرور وصلاحيات حساب الخدمة');
  }

  // Fallback to client Identity Toolkit REST API accounts:signUp with project API key
  const apiKey = getFirebaseApiKey();
  const signUpRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const signUpData = await signUpRes.json() as { localId?: string; error?: { message?: string } };
  if (signUpRes.ok && signUpData.localId) {
    return signUpData.localId;
  }

  if (signUpData.error?.message === 'EMAIL_EXISTS') {
    // If account already exists with this exact email & password, verify credentials via signInWithPassword
    const signInRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const signInData = await signInRes.json() as { localId?: string; error?: { message?: string } };
    if (signInRes.ok && signInData.localId) {
      return signInData.localId;
    }
    throw new TeacherServiceError(409, 'اسم المستخدم مستخدم بالفعل. اختر اسمًا مختلفًا');
  }

  if (signUpData.error?.message?.startsWith('WEAK_PASSWORD')) {
    throw new TeacherServiceError(400, 'كلمة المرور لا تستوفي سياسة Firebase للمشروع');
  }

  throw new TeacherServiceError(503, 'تعذّر إنشاء حساب المعلم في Firebase Authentication. راجع تفعيل البريد وكلمة المرور وصلاحيات حساب الخدمة');
}

async function expectTeacher(
  { tenant, dal, store }: TeacherServiceContext, id: string, version: number
) {
  const path = profilePath(tenant.id, id);
  const snapshot = await store.getDocument<TeacherProfile>(path);
  if (snapshot.exists) {
    if (snapshot.data.tenantId !== tenant.id || snapshot.data.id !== id) {
      throw new TeacherServiceError(404, 'المعلم غير موجود في هذا السنتر');
    }
    const existingVersion = typeof snapshot.data.version === 'number' ? snapshot.data.version : 0;
    if (existingVersion !== version || !snapshot.updateTime) {
      throw new TeacherServiceError(409, 'بيانات المعلم اتعدلت من جهاز تاني. حدّث القائمة وحاول مرة أخرى');
    }
    return { path, previous: normalizeTeacherProfile(snapshot.data), precondition: { updateTime: snapshot.updateTime } };
  }

  if (version !== 0) throw new TeacherServiceError(409, 'حدّث قائمة المعلمين وحاول مرة أخرى');
  if (!/^teacher-[a-f0-9-]{36}$/.test(id)) {
    const teacher = await dal.getUserById(id);
    if (teacher?.tenantId !== tenant.id || teacher.role !== 'TEACHER') {
      throw new TeacherServiceError(404, 'المعلم غير موجود في هذا السنتر');
    }
  }
  return { path, previous: undefined, precondition: { exists: false } };
}

export async function saveTeacherProfile(
  context: TeacherServiceContext,
  id: string,
  version: number,
  input: TeacherInput,
  password?: string,
  provision: (uid: string, email: string, password: string) => Promise<string | void> = provisionUsernameAccount,
): Promise<TeacherProfile> {
  const { tenant, store, dal } = context;
  const { path, previous, precondition } = await expectTeacher(context, id, version);
  if (previous && !previous.active) throw new TeacherServiceError(409, 'حساب المعلم مؤرشف');

  const masterData = await listMasterData(context);
  if (invalidTeacherLevel(input.contracts, masterData.stages, previous?.contracts)) {
    throw new TeacherServiceError(400, 'اختر المراحل والصفوف من البيانات الأساسية');
  }
  const subjects = new Set(masterData.subjects.map(subject => subject.id));
  const previousSubjects = new Set(previous?.subjectIds ?? []);
  if (input.subjectIds.some(subjectId => !subjects.has(subjectId) && !previousSubjects.has(subjectId))) {
    throw new TeacherServiceError(400, 'اختر المواد من قائمة هذا السنتر');
  }
  const cleanSubjectIds = input.subjectIds.filter(subjectId => subjects.has(subjectId));

  const profile: TeacherProfile = {
    ...input,
    avatarUrl: input.avatarUrl !== undefined ? input.avatarUrl : (previous?.avatarUrl ?? null),
    email: input.email !== undefined ? input.email : (previous?.email ?? null),
    bio: input.bio !== undefined ? input.bio : (previous?.bio ?? null),
    stages: input.stages ?? previous?.stages ?? [],
    specialties: input.specialties ?? previous?.specialties ?? [],
    authEmail: previous?.authEmail ?? (input.login?.mode === 'username' ? loginEmail(tenant, input.login) : null),
    linkedGoogleEmail: previous?.linkedGoogleEmail ?? (input.login?.mode === 'google' ? loginEmail(tenant, input.login) : null),
    subjectIds: cleanSubjectIds,
    id,
    tenantId: tenant.id,
    active: true,
    version: version + 1,
    updatedAt: new Date().toISOString(),
  };
  const writes: FirestoreWriteOperation[] = [
    { type: 'set', documentPath: path, data: { ...profile }, currentDocument: precondition },
  ];
  const previousPath = previous?.login && await loginPath(tenant, previous.login.mode, loginEmail(tenant, previous.login));
  const email = input.login && loginEmail(tenant, input.login);
  const nextPath = input.login && email && await loginPath(tenant, input.login.mode, email);

  if (input.login && email && nextPath && nextPath !== previousPath) {
    const existingLink = await store.getDocument<LoginLink>(nextPath);
    if (existingLink.exists) throw new TeacherServiceError(409, 'بيانات الدخول مستخدمة لمعلم آخر في هذا السنتر');

    let uid: string | null = null;
    if (input.login.mode === 'username') {
      if (!password || password.length < 8 || password.length > 128) {
        throw new TeacherServiceError(400, 'كلمة مرور المعلم مطلوبة ومن 8 إلى 128 حرفًا');
      }
      const username = input.login.username;
      const usernameDocPath = `system_usernames/${username}`;
      const existingUsername = await store.getDocument<{ teacherId: string; tenantId: string }>(usernameDocPath);
      if (existingUsername.exists && (existingUsername.data.teacherId !== id || existingUsername.data.tenantId !== tenant.id)) {
        throw new TeacherServiceError(409, 'اسم المستخدم مستخدم بالفعل في المنصة. اختر اسماً مختلفاً');
      }

      const defaultUid = `yc_${await digest(JSON.stringify([tenant.id, id, email]))}`;
      uid = (await provision(defaultUid, email, password)) || defaultUid;

      writes.push({
        type: 'set',
        documentPath: usernameDocPath,
        data: {
          username,
          email,
          uid,
          teacherId: id,
          tenantId: tenant.id,
          tenantSlug: tenant.slug,
          createdAt: profile.updatedAt,
        },
      });

      writes.push({
        type: 'set',
        documentPath: `staff_memberships/${uid}`,
        data: {
          uid,
          email,
          displayName: input.fullName,
          tenantId: tenant.id,
          role: 'TEACHER',
          teacherId: id,
          isActive: true,
        },
      });

      writes.push({
        type: 'set',
        documentPath: `users/${uid}`,
        data: {
          uid,
          teacherId: id,
          tenantId: tenant.id,
          fullName: input.fullName,
          username,
          phone: input.phone,
          phone2: input.phone2 || null,
          avatarUrl: profile.avatarUrl || input.avatarData || null,
          role: 'TEACHER',
          permissions: input.permissions,
          tabs: input.tabs,
          status: 'active',
          createdAt: profile.updatedAt,
          updatedAt: profile.updatedAt,
        },
      });
    }

    writes.push({
      type: 'set', documentPath: nextPath, currentDocument: { exists: false },
      data: { teacherId: id, tenantId: tenant.id, uid },
    });
  }

  if (input.login && email && nextPath && nextPath === previousPath && input.login.mode === 'username' && password) {
    if (password.length < 8 || password.length > 128) {
      throw new TeacherServiceError(400, 'كلمة مرور المعلم يجب أن تكون من 8 إلى 128 حرفًا');
    }
    const existingLink = await store.getDocument<LoginLink>(nextPath);
    const targetUid =
      (existingLink.exists && existingLink.data.uid) ||
      `yc_${await digest(JSON.stringify([tenant.id, id, email]))}`;
    await updateAuthAccountPassword(targetUid, email, password);

    const username = input.login.username.trim().toLowerCase();
    writes.push({
      type: 'set',
      documentPath: `system_usernames/${username}`,
      data: {
        username,
        email,
        uid: targetUid,
        teacherId: id,
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
        role: 'TEACHER',
        updatedAt: profile.updatedAt,
      },
    });
    writes.push({
      type: 'set',
      documentPath: `staff_memberships/${targetUid}`,
      data: {
        uid: targetUid,
        email,
        displayName: input.fullName,
        tenantId: tenant.id,
        role: 'TEACHER',
        teacherId: id,
        isActive: true,
      },
    });
  }

  if (previous?.login?.mode === 'username' && input.login?.mode === 'username' && previous.login.username !== input.login.username) {
    writes.push({ type: 'delete', documentPath: `system_usernames/${previous.login.username}` });
  }

  if (previousPath && previousPath !== nextPath) {
    writes.push({ type: 'delete', documentPath: previousPath });
  }
  await store.commit(writes);
  return profile;
}

async function updateAuthAccountPassword(uid: string, email: string, password: string): Promise<void> {
  const token = await getServiceAccountAccessToken(fetch, 'https://www.googleapis.com/auth/identitytoolkit').catch(() => null);
  if (token) {
    const url = `https://identitytoolkit.googleapis.com/v1/projects/${getFirebaseProjectId()}/accounts:update`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: uid, email, password }),
    });
    const result = await res.json().catch(() => ({})) as { error?: { message?: string } };
    if (!res.ok) {
      if (result.error?.message?.startsWith('WEAK_PASSWORD')) {
        throw new TeacherServiceError(400, 'كلمة المرور لا تستوفي سياسة Firebase للمشروع');
      }
      throw new TeacherServiceError(503, 'تعذّر تحديث كلمة مرور المعلم في Firebase Authentication');
    }
    return;
  }
  await provisionUsernameAccount(uid, email, password);
}

export async function deleteTeacherProfile(context: TeacherServiceContext, id: string, version: number) {
  const { tenant, store } = context;
  const { path, previous, precondition } = await expectTeacher(context, id, version);
  const writes: FirestoreWriteOperation[] = [
    { type: 'delete', documentPath: path, currentDocument: precondition },
  ];

  if (previous?.login) {
    const prevEmail = loginEmail(tenant, previous.login);
    const prevLoginPath = await loginPath(tenant, previous.login.mode, prevEmail);
    const existingLink = await store.getDocument<LoginLink>(prevLoginPath).catch(() => ({ exists: false as const, data: undefined }));
    writes.push({ type: 'delete', documentPath: prevLoginPath });

    if (previous.login.mode === 'username') {
      const username = previous.login.username.trim().toLowerCase();
      if (username) {
        writes.push({ type: 'delete', documentPath: `system_usernames/${username}` });
      }
      const prevUid =
        (existingLink.exists && existingLink.data?.uid) ||
        `yc_${await digest(JSON.stringify([tenant.id, id, prevEmail]))}`;
      writes.push({ type: 'delete', documentPath: `staff_memberships/${prevUid}` });
    }
  }

  await store.commit(writes);
  return { deleted: true, id };
}

export async function archiveTeacherProfile(context: TeacherServiceContext, id: string, version: number) {
  const { tenant, store, dal } = context;
  const { path, previous, precondition } = await expectTeacher(context, id, version);
  if (previous && !previous.active) return previous;
  const teacher = previous ? undefined : await dal.getUserById(id);
  const profile: TeacherProfile = {
    ...(previous ?? {
      fullName: teacher?.fullName ?? '', phone: teacher?.phone ?? '', phone2: '',
      avatarData: null, contracts: [], subjectIds: [], login: null, permissions: [], tabs: [],
    }),
    id, tenantId: tenant.id, active: false, version: version + 1, updatedAt: new Date().toISOString(),
  };
  const writes: FirestoreWriteOperation[] = [
    { type: 'set', documentPath: path, data: { ...profile }, currentDocument: precondition },
  ];
  if (previous?.login) {
    const prevLoginPath = await loginPath(tenant, previous.login.mode, loginEmail(tenant, previous.login));
    writes.push({ type: 'delete', documentPath: prevLoginPath });
    if (previous.login.mode === 'username') {
      const prevEmail = loginEmail(tenant, previous.login);
      const existingLink = await store.getDocument<LoginLink>(prevLoginPath);
      const prevUid =
        (existingLink.exists && existingLink.data.uid) ||
        `yc_${await digest(JSON.stringify([tenant.id, id, prevEmail]))}`;
      writes.push({
        type: 'set',
        documentPath: `staff_memberships/${prevUid}`,
        data: {
          uid: prevUid,
          email: prevEmail,
          displayName: profile.fullName,
          tenantId: tenant.id,
          role: 'TEACHER',
          teacherId: id,
          isActive: false,
        },
      });
    }
  }
  await store.commit(writes);
  return profile;
}

export async function getSignedInTeacher({ tenant, store }: TeacherServiceContext, token: VerifiedFirebaseToken) {
  const firebase = token.rawClaims.firebase as { sign_in_provider?: string } | undefined;
  const mode = firebase?.sign_in_provider === 'google.com' && token.emailVerified ? 'google'
    : firebase?.sign_in_provider === 'password' ? 'username' : null;
  const email = token.email?.trim().toLowerCase();
  const unauthorized = () => new TeacherServiceError(403, 'حساب الدخول ده مش مرتبط بمعلم نشط في هذا السنتر');
  if (!mode || !email) throw unauthorized();

  const matchesMigratedUsernameEmail = (username: string) =>
    email === teacherPasswordEmail(tenant.slug, username) ||
    (tenant.slug === 'elmaher' && email === teacherPasswordEmail('al-maher', username));

  const link = await store.getDocument<LoginLink>(await loginPath(tenant, mode, email));
  if (link.exists && link.data.tenantId === tenant.id && (mode !== 'username' || link.data.uid === token.uid)) {
    const record = await store.getDocument<TeacherProfile>(profilePath(tenant.id, link.data.teacherId));
    if (record.exists) {
      const normalized = normalizeTeacherProfile(record.data);
      if (
        normalized.active &&
        normalized.tenantId === tenant.id &&
        normalized.login?.mode === mode &&
        loginEmail(tenant, normalized.login) === email
      ) {
        return normalized;
      }
    }
  }

  // Fallback for teachers linked via verified staff_memberships (migrated slugs, renamed usernames, or Google-linked accounts)
  const membership = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${token.uid}`);
  if (
    membership.exists &&
    membership.data.isActive &&
    membership.data.role === 'TEACHER' &&
    membership.data.tenantId === tenant.id &&
    membership.data.teacherId
  ) {
    const record = await store.getDocument<TeacherProfile & { uid?: string }>(
      profilePath(tenant.id, membership.data.teacherId)
    );
    if (record.exists) {
      const normalized = normalizeTeacherProfile(record.data);
      const legacyUidMatch = !normalized.login && record.data.uid === token.uid;
      const membershipEmailMatch = Boolean(membership.data.email && membership.data.email.trim().toLowerCase() === email);
      const authEmailMatch = Boolean(normalized.authEmail && normalized.authEmail.trim().toLowerCase() === email);
      const usernameLoginMatch =
        mode === 'username' &&
        ((normalized.login?.mode === 'username' && matchesMigratedUsernameEmail(normalized.login.username)) ||
          authEmailMatch ||
          membershipEmailMatch);
      const googleLoginMatch =
        mode === 'google' &&
        token.emailVerified &&
        ((normalized.login?.mode === 'google' && normalized.login.email.trim().toLowerCase() === email) ||
          (normalized.linkedGoogleEmail && normalized.linkedGoogleEmail.trim().toLowerCase() === email) ||
          membershipEmailMatch);
      if (normalized.active && normalized.tenantId === tenant.id && (usernameLoginMatch || googleLoginMatch || legacyUidMatch)) {
        return normalized;
      }
    }
  }

  throw unauthorized();
}

export interface ReadTeacherPortalOptions {
  teacherUid?: string;
  teacherEmail?: string;
  weekStart?: string;
}

type StoreLessonExam = {
  id?: string;
  sessionId?: string;
  groupId?: string;
  totalMarks?: number;
};

type StoreLessonGrade = {
  id?: string;
  examId?: string;
  studentId?: string;
  groupId?: string;
  score?: number;
  homeworkCompleted?: boolean;
};

function mergeTeacherSessions(groups: Group[], persisted: Session[], from: string, through: string): Session[] {
  const normalizedGroups = groups
    .filter((g) => g.isActive !== false)
    .map((g) => ({
      ...g,
      effectiveFrom: g.effectiveFrom || (g.createdAt ? g.createdAt.slice(0, 16) : '2000-01-01T00:00'),
      weeklySlots: g.weeklySlots && g.weeklySlots.length > 0 ? g.weeklySlots : weeklySlots(g),
      pricing: g.pricing ?? { model: 'fixed_session' as const, sessionFee: g.sessionFee ?? 0, centerFee: 0 },
    }));
  const generated = recurringSessions(normalizedGroups, from, through);
  const byId = new Map<string, Session>();
  for (const s of generated) byId.set(s.id, s);
  for (const s of persisted) {
    if (s.sessionDate >= from && s.sessionDate <= through) {
      byId.set(s.id, s);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    `${a.sessionDate}T${a.startTime}`.localeCompare(`${b.sessionDate}T${b.startTime}`)
  );
}

export async function readTeacherPortal(
  context: TeacherServiceContext,
  teacher: TeacherProfile,
  month: number,
  year: number,
  options?: ReadTeacherPortalOptions
) {
  const { tenant, dal, store } = context;
  const nowCairo = cairoClock();
  const today = nowCairo.slice(0, 10);
  const currentTime = nowCairo.slice(11, 16);
  const seeSchedule = canUseTeacherTab(teacher, 'schedule');
  const seeStudents = canUseTeacherTab(teacher, 'students');
  const requestExtra = canUseTeacherTab(teacher, 'extraSession');
  const seeAccount = canUseTeacherTab(teacher, 'account');
  const needsGroups = seeSchedule || seeStudents || requestExtra || seeAccount;
  const groups = needsGroups ? await dal.getGroups(tenant.id) : [];

  const teacherAliases = new Set([teacher.id, options?.teacherUid].filter((v): v is string => Boolean(v)));
  const ownGroups = groups.filter((group) => group.isActive !== false && teacherAliases.has(group.teacherId));
  const ownGroupIds = new Set(ownGroups.map((g) => g.id));
  const activeGroups = groups.filter((g) => g.isActive !== false);

  const dalMeta = dal as IDataProvider & {
    attendance?: Attendance[];
  };
  const hasStoreQuery = typeof store?.queryCollection === 'function';

  const windowFrom = options?.weekStart ? shiftDate(options.weekStart, -7) : shiftDate(today, -21);
  const windowThrough = options?.weekStart ? shiftDate(options.weekStart, 14) : shiftDate(today, 35);

  const schedulePromise: Promise<Session[]> =
    seeSchedule || (seeStudents && typeof dal.getSessions === 'function')
      ? dal.getSessions(tenant.id)
      : Promise.resolve([]);
  const rosterPromise: Promise<[Enrollment[], User[]] | null> = seeStudents
    ? Promise.all([dal.getEnrollments(tenant.id), dal.getUsers(tenant.id, { role: 'STUDENT' })])
    : Promise.resolve(null);
  const statementPromise = seeAccount
    ? dal.calculateMonthlyTeacherPayroll({
        tenantId: tenant.id,
        teacherId: teacher.id,
        month,
        year,
        teacherProfile: teacher,
        persistDraft: false,
      })
    : Promise.resolve(null);
  const roomsPromise: Promise<Classroom[]> =
    seeSchedule && typeof dal.getClassrooms === 'function'
      ? dal.getClassrooms(tenant.id)
      : Promise.resolve([]);
  const masterPromise: Promise<MasterData | null> =
    needsGroups || canUseTeacherTab(teacher, 'profile')
      ? Promise.all([
          typeof dal.getBranches === 'function' ? dal.getBranches(tenant.id).catch(() => []) : Promise.resolve([]),
          typeof dal.getStages === 'function' ? dal.getStages(tenant.id) : Promise.resolve([]),
          typeof dal.getSubjects === 'function' ? dal.getSubjects(tenant.id) : Promise.resolve([]),
        ]).then(([branches, stages, subjects]) => ({ branches, stages, subjects }))
      : Promise.resolve(null);
  const extraRequestsPromise =
    (seeSchedule || requestExtra) && hasStoreQuery
      ? listExtraSessionRequests({ tenant, dal, store })
      : Promise.resolve([]);
  const examsPromise =
    seeStudents && hasStoreQuery
      ? store.queryCollection<StoreLessonExam>('lesson_exams', [{ fieldPath: 'tenantId', op: 'EQUAL', value: tenant.id }])
      : Promise.resolve([]);
  const gradesPromise =
    seeStudents && hasStoreQuery
      ? store.queryCollection<StoreLessonGrade>('lesson_grades', [{ fieldPath: 'tenantId', op: 'EQUAL', value: tenant.id }])
      : Promise.resolve([]);

  const [
    schedule,
    roster,
    statement,
    rooms,
    masterData,
    extraRequests,
    lessonExamsRows,
    lessonGradesRows,
  ] = await Promise.all([
    schedulePromise,
    rosterPromise,
    statementPromise,
    roomsPromise,
    masterPromise,
    extraRequestsPromise,
    examsPromise,
    gradesPromise,
  ]);

  const branchNameById = new Map((masterData?.branches ?? []).map((b) => [b.id, b.nameAr]));
  const stageNameById = new Map((masterData?.stages ?? []).map((s) => [s.id, s.nameAr]));
  const gradeNameById = new Map<string, string>();
  for (const stage of masterData?.stages ?? []) {
    for (const grade of stage.grades ?? []) {
      gradeNameById.set(grade.id, grade.nameAr);
    }
  }
  const subjectNameById = new Map((masterData?.subjects ?? []).map((s) => [s.id, s.nameAr]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  const ownMergedSessions = seeSchedule
    ? mergeTeacherSessions(
        ownGroups,
        schedule.filter((s) => ownGroupIds.has(s.groupId) || teacherAliases.has(s.teacherId)),
        windowFrom,
        windowThrough
      )
    : [];
  const allOccupancySessions = seeSchedule ? mergeTeacherSessions(activeGroups, schedule, windowFrom, windowThrough) : [];

  const enrollments = roster?.[0] ?? [];
  const studentUsers = roster?.[1] ?? [];
  const activeOwnEnrollments = enrollments.filter((enrollment) => {
    const legacyStatus = (enrollment as { status?: string }).status;
    const isActive = enrollment.isActive !== false && legacyStatus !== 'inactive' && legacyStatus !== 'withdrawn';
    return isActive && ownGroupIds.has(enrollment.groupId);
  });

  const groupCounts = new Map<string, number>();
  const enrollmentsByStudent = new Map<string, typeof activeOwnEnrollments>();
  for (const enrollment of activeOwnEnrollments) {
    groupCounts.set(enrollment.groupId, (groupCounts.get(enrollment.groupId) ?? 0) + 1);
    const list = enrollmentsByStudent.get(enrollment.studentId) ?? [];
    list.push(enrollment);
    enrollmentsByStudent.set(enrollment.studentId, list);
  }
  const allowedStudents = new Set(enrollmentsByStudent.keys());

  const dalAttendance: Attendance[] = Array.isArray(dalMeta.attendance) ? dalMeta.attendance : [];
  const ownSessionIds = new Set(
    schedule.filter((s) => ownGroupIds.has(s.groupId) || teacherAliases.has(s.teacherId)).map((s) => s.id)
  );
  const attendanceByStudent = new Map<string, { present: number; late: number; absent: number; lastDate: string | null }>();
  for (const rec of dalAttendance) {
    if (!allowedStudents.has(rec.studentId)) continue;
    if (ownSessionIds.size > 0 && !ownSessionIds.has(rec.sessionId)) continue;
    const stat = attendanceByStudent.get(rec.studentId) ?? { present: 0, late: 0, absent: 0, lastDate: null };
    if (rec.status === 'present') stat.present += 1;
    else if (rec.status === 'late') stat.late += 1;
    else if (rec.status === 'absent') stat.absent += 1;
    const stamp = rec.scannedAt || null;
    if (stamp && (!stat.lastDate || stamp > stat.lastDate)) stat.lastDate = stamp;
    attendanceByStudent.set(rec.studentId, stat);
  }

  const examMaxById = new Map<string, number>();
  for (const row of lessonExamsRows) {
    const id = row.data.id || row.id;
    const gid = row.data.groupId;
    if (gid && !ownGroupIds.has(gid)) continue;
    if (typeof row.data.totalMarks === 'number' && row.data.totalMarks > 0) {
      examMaxById.set(id, row.data.totalMarks);
    }
  }
  const gradeSumByStudent = new Map<string, { pctSum: number; count: number; hwDone: number; hwTotal: number }>();
  for (const row of lessonGradesRows) {
    const sid = row.data.studentId;
    if (!sid || !allowedStudents.has(sid)) continue;
    const gid = row.data.groupId;
    if (gid && !ownGroupIds.has(gid)) continue;
    const stats = gradeSumByStudent.get(sid) ?? { pctSum: 0, count: 0, hwDone: 0, hwTotal: 0 };
    if (typeof row.data.homeworkCompleted === 'boolean') {
      stats.hwTotal += 1;
      if (row.data.homeworkCompleted) stats.hwDone += 1;
    }
    const maxMarks = row.data.examId ? examMaxById.get(row.data.examId) : undefined;
    if (typeof row.data.score === 'number' && maxMarks && maxMarks > 0) {
      stats.pctSum += (row.data.score / maxMarks) * 100;
      stats.count += 1;
    }
    gradeSumByStudent.set(sid, stats);
  }

  const mappedStudents = studentUsers
    .filter((student) => allowedStudents.has(student.id) && student.isActive !== false)
    .map((student) => {
      const stEnrollments = enrollmentsByStudent.get(student.id) ?? [];
      const enrolledGroups = stEnrollments.map((enr) => {
        const g = ownGroups.find((item) => item.id === enr.groupId);
        return {
          id: enr.groupId,
          name: g?.nameAr ?? 'مجموعة',
          subjectId: g?.subjectId ?? '',
          subjectName: g?.subjectId ? subjectNameById.get(g.subjectId) ?? '' : '',
          branchId: g?.branchId ?? '',
          branchName: g?.branchId ? branchNameById.get(g.branchId) ?? '' : '',
          gradeId: g?.gradeId ?? '',
          gradeName: g?.gradeId ? gradeNameById.get(g.gradeId) ?? g.gradeId : '',
          enrolledAt: enr.enrolledAt,
        };
      });
      const att = attendanceByStudent.get(student.id) ?? { present: 0, late: 0, absent: 0, lastDate: null };
      const attTotal = att.present + att.late + att.absent;
      const attendanceRate = attTotal > 0 ? Math.round(((att.present + att.late) / attTotal) * 100) : null;
      const perf = gradeSumByStudent.get(student.id);
      const performanceAverage = perf && perf.count > 0 ? Math.round(perf.pctSum / perf.count) : null;

      return {
        id: student.id,
        name: student.fullName,
        code: student.studentCode,
        isActive: student.isActive !== false,
        groupIds: enrolledGroups.map((g) => g.id),
        enrolledGroups,
        attendanceRate,
        presentCount: att.present,
        lateCount: att.late,
        absentCount: att.absent,
        totalAttendanceRecords: attTotal,
        performanceAverage,
        gradedExamsCount: perf?.count ?? 0,
        lastActivityAt: att.lastDate || stEnrollments[0]?.enrolledAt || student.updatedAt || student.createdAt,
        ...(teacher.permissions.includes('viewStudentDetails')
          ? {
              phone: student.phone,
              guardianPhone: student.guardianPhone,
              stage: student.stage,
              stageName: student.stage ? stageNameById.get(student.stage) ?? getStageNameArabic(student.stage) : undefined,
              grade: student.grade,
              gradeName: student.grade ? gradeNameById.get(student.grade) ?? student.grade : undefined,
              division: student.division,
            }
          : {}),
      };
    });

  const attRates = mappedStudents.map((s) => s.attendanceRate).filter((v): v is number => v !== null);
  const perfRates = mappedStudents.map((s) => s.performanceAverage).filter((v): v is number => v !== null);

  const enrichedOwnGroups = ownGroups.map((group) => ({
    id: group.id,
    name: group.nameAr,
    branchId: group.branchId ?? '',
    branchName: group.branchId ? branchNameById.get(group.branchId) ?? '' : '',
    stageId: group.stageId ?? '',
    stageName: group.stageId ? stageNameById.get(group.stageId) ?? getStageNameArabic(group.stageId) : '',
    gradeId: group.gradeId ?? '',
    gradeName: group.gradeId ? gradeNameById.get(group.gradeId) ?? group.gradeId : '',
    subjectId: group.subjectId ?? '',
    subjectName: group.subjectId ? subjectNameById.get(group.subjectId) ?? '' : '',
    classroomId: group.classroomId ?? '',
    classroomName: (group.classroomId ? roomById.get(group.classroomId)?.nameAr : undefined) ?? '',
    scheduleDay: group.scheduleDay,
    startTime: group.startTime,
    endTime: group.endTime,
    weeklySlots: group.weeklySlots ?? [],
    maxStudents: group.maxStudents,
    studentCount: groupCounts.get(group.id) ?? 0,
  }));

  const resolvedAvatar = teacher.avatarData ?? (teacher as { avatarUrl?: string | null }).avatarUrl ?? null;
  const resolvedUsername = teacher.login?.mode === 'username' ? teacher.login.username : null;
  const resolvedEmail =
    options?.teacherEmail && !options.teacherEmail.endsWith('.invalid')
      ? options.teacherEmail
      : (teacher as { email?: string | null }).email ?? (teacher.login?.mode === 'google' ? teacher.login.email : null);

  return {
    teacher: {
      id: teacher.id,
      uid: options?.teacherUid ?? null,
      fullName: teacher.fullName,
      phone: teacher.phone,
      phone2: teacher.phone2,
      avatarData: resolvedAvatar,
      avatarUrl: resolvedAvatar,
      username: resolvedUsername,
      email: resolvedEmail,
      linkedGoogleEmail: teacher.linkedGoogleEmail ?? (teacher.login?.mode === 'google' ? teacher.login.email : null),
      bio: (teacher as { bio?: string | null }).bio ?? null,
      stages: (teacher as { stages?: string[] }).stages ?? [],
      specialties: (teacher as { specialties?: string[] }).specialties ?? [],
      subjectIds: teacher.subjectIds,
      subjects: teacher.subjectIds.map((sid) => ({ id: sid, nameAr: subjectNameById.get(sid) ?? sid })),
      availableStages: (masterData?.stages ?? []).map((st) => ({ id: st.id, nameAr: st.nameAr })),
      availableSubjects: (masterData?.subjects ?? []).map((sub) => ({ id: sub.id, nameAr: sub.nameAr, stage: sub.stage, grade: sub.grade })),
      active: teacher.active,
      version: teacher.version,
      updatedAt: teacher.updatedAt,
      contracts: teacher.contracts,
      permissions: teacher.permissions,
      tabs: teacher.tabs,
    },
    schedule: ownMergedSessions
      .filter(
        (session) =>
          ownGroupIds.has(session.groupId) &&
          session.status !== 'canceled' &&
          session.status !== 'postponed' &&
          (session.sessionDate > today || (session.sessionDate === today && session.endTime >= currentTime))
      )
      .map((session) => {
        const group = ownGroups.find((item) => item.id === session.groupId);
        const roomId = session.classroomId ?? group?.classroomId ?? '';
        const room = roomId ? roomById.get(roomId) : undefined;
        return {
          id: session.id,
          date: session.sessionDate,
          start: session.startTime,
          end: session.endTime,
          groupId: session.groupId,
          groupName: group?.nameAr ?? 'حصة',
          classroomId: roomId,
          classroomName: room?.nameAr,
          branchId: group?.branchId ?? room?.branchId ?? '',
          branchName: group?.branchId ? branchNameById.get(group.branchId) ?? '' : '',
          stageName: group?.stageId ? stageNameById.get(group.stageId) ?? '' : '',
          gradeId: group?.gradeId ?? '',
          gradeName: group?.gradeId ? gradeNameById.get(group.gradeId) ?? group.gradeId : '',
          subjectId: group?.subjectId ?? '',
          subjectName: group?.subjectId ? subjectNameById.get(group.subjectId) ?? '' : '',
          status: session.status,
          enrolledCount: groupCounts.get(session.groupId) ?? 0,
        };
      })
      .sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`)),
    timetable: seeSchedule
      ? {
          today,
          windowFrom,
          windowThrough,
          sessions: ownMergedSessions.map((session) => {
            const group = ownGroups.find((item) => item.id === session.groupId);
            const roomId = session.classroomId ?? group?.classroomId ?? '';
            const room = roomId ? roomById.get(roomId) : undefined;
            return {
              id: session.id,
              groupId: session.groupId,
              groupName: group?.nameAr ?? 'حصة',
              date: session.sessionDate,
              startTime: session.startTime,
              endTime: session.endTime,
              classroomId: roomId,
              classroomName: room?.nameAr ?? '',
              branchId: group?.branchId ?? room?.branchId ?? '',
              branchName: group?.branchId ? branchNameById.get(group.branchId) ?? '' : '',
              stageId: group?.stageId ?? '',
              stageName: group?.stageId ? stageNameById.get(group.stageId) ?? '' : '',
              gradeId: group?.gradeId ?? '',
              gradeName: group?.gradeId ? gradeNameById.get(group.gradeId) ?? group.gradeId : '',
              subjectId: group?.subjectId ?? '',
              subjectName: group?.subjectId ? subjectNameById.get(group.subjectId) ?? '' : '',
              status: session.status,
              notes: session.notes,
              enrolledCount: groupCounts.get(session.groupId) ?? 0,
            };
          }),
          roomOccupancy: allOccupancySessions
            .filter((session) => session.status !== 'canceled' && session.status !== 'postponed')
            .map((session) => {
              const group = activeGroups.find((item) => item.id === session.groupId);
              const isOwn = ownGroupIds.has(session.groupId);
              const roomId = session.classroomId ?? group?.classroomId ?? '';
              return {
                id: session.id,
                date: session.sessionDate,
                startTime: session.startTime,
                endTime: session.endTime,
                classroomId: roomId,
                classroomName: roomId ? roomById.get(roomId)?.nameAr ?? '' : '',
                branchId: group?.branchId ?? (roomId ? roomById.get(roomId)?.branchId ?? '' : ''),
                groupId: isOwn ? session.groupId : null,
                isOwnTeacher: isOwn,
                label: isOwn ? group?.nameAr ?? 'حصة' : 'محجوز لمجموعة أخرى',
                status: session.status,
              };
            }),
          classrooms: rooms.map((room) => ({
            id: room.id,
            nameAr: room.nameAr,
            branchId: room.branchId,
            branchName: branchNameById.get(room.branchId) ?? '',
            capacity: room.capacity,
            equipment: room.equipment,
            status: (room as { status?: string }).status ?? 'available',
          })),
          branches: masterData?.branches ?? [],
          extraSessionRequests: extraRequests.filter((r) => r.teacherId === teacher.id),
        }
      : null,
    students: mappedStudents,
    studentSummary: seeStudents
      ? {
          totalStudents: mappedStudents.length,
          activeStudents: mappedStudents.filter((s) => s.isActive).length,
          totalGroups: ownGroups.length,
          averageAttendanceRate: attRates.length > 0 ? Math.round(attRates.reduce((a, b) => a + b, 0) / attRates.length) : null,
          averagePerformance: perfRates.length > 0 ? Math.round(perfRates.reduce((a, b) => a + b, 0) / perfRates.length) : null,
        }
      : null,
    assignedGroups: needsGroups ? enrichedOwnGroups : [],
    account: statement
      ? {
          summary: {
            gross: statement.summary.grossCompensation,
            advances: statement.summary.totalAdvances,
            net: statement.summary.netPayrollInvoiced,
          },
          groups: [
            ...statement.centerSubscription.groups.map((group) => ({ id: group.groupId, name: group.groupName, due: group.compensationAmount })),
            ...statement.privateLessons.groups.map((group) => ({ id: group.groupId, name: group.groupName, due: group.totalTeacherShare })),
          ],
          lessons: statement.lessonCompensation?.sessions ?? [],
        }
      : null,
    groups: requestExtra ? ownGroups.map((group) => ({ id: group.id, name: group.nameAr })) : [],
  };
}

export type TeacherPortalData = Awaited<ReturnType<typeof readTeacherPortal>>;

export async function submitTeacherExtraSession(
  { tenant, dal, store }: TeacherServiceContext,
  teacher: TeacherProfile,
  input: { id: string; groupId: string; date: string; time: string; note: string }
) {
  if (!canUseTeacherTab(teacher, 'extraSession')) throw new TeacherServiceError(403, 'طلب محاضرة إضافية يحتاج صلاحية');
  const group = await dal.getGroupById(tenant.id, input.groupId);
  if (!group?.isActive || group.teacherId !== teacher.id) throw new TeacherServiceError(403, 'اختر مجموعة مسندة لك');
  const clock = cairoClock();
  const dateMs = Date.parse(input.date);
  const today = Date.parse(clock.slice(0, 10));
  if (!Number.isFinite(dateMs) || new Date(dateMs).toISOString().slice(0, 10) !== input.date ||
    `${input.date}T${input.time}` <= clock || dateMs >= today + 7 * 86400000) {
    throw new TeacherServiceError(400, 'اختر موعدًا قادمًا خلال الأيام السبعة الحالية بتوقيت القاهرة');
  }
  const request: ExtraSessionRequest = {
    ...input, tenantId: tenant.id, teacherId: teacher.id, teacherName: teacher.fullName,
    groupName: group.nameAr, createdAt: new Date().toISOString(),
  };
  const path = `teacher_extra_sessions/${tenant.id}~${teacher.id}~${input.id}`;
  const previous = await store.getDocument<ExtraSessionRequest>(path);
  if (previous.exists) return previous.data;
  await store.commit([{ type: 'set', documentPath: path, data: { ...request }, currentDocument: { exists: false } }]);
  return request;
}

export async function updateTeacherSelfProfile(
  context: TeacherServiceContext,
  teacher: TeacherProfile,
  token: VerifiedFirebaseToken,
  rawPayload: Record<string, unknown>,
  options?: { adminStore?: ILessonScoreStore }
): Promise<TeacherProfile> {
  for (const forbidden of FORBIDDEN_TEACHER_SELF_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(rawPayload, forbidden)) {
      throw new TeacherServiceError(
        403,
        `لا يمكنك تعديل الحقل المحمي (${forbidden})؛ هذا الإجراء مقصور على إدارة السنتر.`
      );
    }
  }

  const parsed = teacherSelfProfileSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new TeacherServiceError(400, parsed.error.issues[0]?.message || 'بيانات الملف الشخصي غير صالحة');
  }
  const input = parsed.data;
  const { tenant, store } = context;

  const docPath = profilePath(tenant.id, teacher.id);
  const currentDoc = await store.getDocument<TeacherProfile>(docPath);
  if (!currentDoc.exists) {
    throw new TeacherServiceError(404, 'ملف المعلم غير موجود');
  }
  const current = normalizeTeacherProfile(currentDoc.data);
  if (!current.active || current.tenantId !== tenant.id) {
    throw new TeacherServiceError(403, 'حساب المعلم غير نشط');
  }
  if (input.version !== undefined && current.version !== input.version) {
    throw new TeacherServiceError(409, 'تم تحديث ملفك الشخصي من نافذة أخرى. حدّث الصفحة ثم أعد الحفظ.');
  }

  const masterData = await listMasterData(context);
  const validSubjectIds = new Set(masterData.subjects.map((s) => s.id));
  const previousSubjects = new Set(current.subjectIds);
  if (input.subjectIds.some((sid) => !validSubjectIds.has(sid) && !previousSubjects.has(sid))) {
    throw new TeacherServiceError(400, 'اختر المواد الدراسية من قائمة السنتر المعتمدة');
  }
  const validStageIds = new Set([
    ...masterData.stages.map((s) => s.id),
    'primary',
    'preparatory',
    'secondary',
    'kindergarten',
  ]);
  if (input.stages.some((st) => !validStageIds.has(st) && !(current.stages ?? []).includes(st))) {
    throw new TeacherServiceError(400, 'اختر مراحل تعليمية صالحة');
  }

  const now = new Date().toISOString();
  const nextProfile: TeacherProfile = {
    ...current,
    fullName: input.fullName,
    phone: input.phone,
    phone2: input.phone2,
    email: input.email ?? null,
    bio: input.bio ?? null,
    stages: input.stages,
    subjectIds: input.subjectIds,
    specialties: input.specialties,
    version: current.version + 1,
    updatedAt: now,
  };

  await store.commit([
    {
      type: 'set',
      documentPath: docPath,
      data: { ...nextProfile },
      currentDocument: currentDoc.updateTime ? { updateTime: currentDoc.updateTime } : undefined,
    },
  ]);

  // Best-effort mirror to users/staff_memberships via Admin store when configured (never weakens client rules)
  try {
    const adminStore =
      options?.adminStore ??
      (await createServerFirestoreStore({ callerIdToken: '', requireServiceAccount: true }).catch(() => null));
    if (adminStore) {
      const [userSnap, membershipSnap] = await Promise.all([
        adminStore.getDocument<Record<string, unknown>>(`users/${token.uid}`),
        adminStore.getDocument<Record<string, unknown>>(`staff_memberships/${token.uid}`),
      ]);
      const adminWrites: FirestoreWriteOperation[] = [];
      if (userSnap.exists) {
        adminWrites.push({
          type: 'set',
          documentPath: `users/${token.uid}`,
          data: {
            ...userSnap.data,
            fullName: input.fullName,
            phone: input.phone,
            phone2: input.phone2 || null,
            email: input.email ?? userSnap.data.email ?? null,
            updatedAt: now,
          },
        });
      }
      if (membershipSnap.exists) {
        adminWrites.push({
          type: 'set',
          documentPath: `staff_memberships/${token.uid}`,
          data: {
            ...membershipSnap.data,
            displayName: input.fullName,
          },
        });
      }
      if (adminWrites.length > 0) {
        await adminStore.commit(adminWrites);
      }
    }
  } catch {
    // Non-fatal: teacher_profiles is authoritative and already committed.
  }

  return nextProfile;
}

export async function updateTeacherAvatar(
  context: TeacherServiceContext,
  teacher: TeacherProfile,
  token: VerifiedFirebaseToken,
  nextAvatarUrl: string | null,
  options?: { adminStore?: ILessonScoreStore }
): Promise<{ profile: TeacherProfile; previousAvatarUrl: string | null }> {
  const { tenant, store } = context;
  const docPath = profilePath(tenant.id, teacher.id);
  const currentDoc = await store.getDocument<TeacherProfile>(docPath);
  if (!currentDoc.exists) {
    throw new TeacherServiceError(404, 'ملف المعلم غير موجود');
  }
  const current = normalizeTeacherProfile(currentDoc.data);
  if (!current.active || current.tenantId !== tenant.id) {
    throw new TeacherServiceError(403, 'حساب المعلم غير نشط');
  }

  const previousAvatarUrl = current.avatarUrl ?? current.avatarData ?? null;
  const now = new Date().toISOString();
  const nextProfile: TeacherProfile = {
    ...current,
    avatarUrl: nextAvatarUrl,
    avatarData: null,
    version: current.version + 1,
    updatedAt: now,
  };

  const writes: FirestoreWriteOperation[] = [
    {
      type: 'set',
      documentPath: docPath,
      data: { ...nextProfile },
      currentDocument: currentDoc.updateTime ? { updateTime: currentDoc.updateTime } : undefined,
    },
  ];

  // Safely mirror avatarUrl & photoUrl on users/{uid} if document exists
  const userSnap = await store.getDocument<Record<string, unknown>>(`users/${token.uid}`).catch(() => ({ exists: false as const }));
  if (userSnap.exists) {
    writes.push({
      type: 'set',
      documentPath: `users/${token.uid}`,
      data: {
        ...userSnap.data,
        avatarUrl: nextAvatarUrl,
        photoUrl: nextAvatarUrl,
        updatedAt: now,
      },
    });
  }

  const commitStore = options?.adminStore ?? store;
  await commitStore.commit(writes);
  return { profile: nextProfile, previousAvatarUrl };
}

export async function changeTeacherUsername(
  context: TeacherServiceContext,
  teacher: TeacherProfile,
  token: VerifiedFirebaseToken,
  rawPayload: Record<string, unknown>,
  options?: { adminStore?: ILessonScoreStore }
): Promise<{ username: string; uid: string; profile: TeacherProfile }> {
  const parsed = teacherUsernameChangeSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new TeacherServiceError(400, parsed.error.issues[0]?.message || 'اسم المستخدم غير صالح');
  }
  const newUsername = parsed.data.newUsername;
  const { tenant } = context;

  let adminStore = options?.adminStore ?? null;
  if (!adminStore) {
    try {
      adminStore = await createServerFirestoreStore({ callerIdToken: '', requireServiceAccount: true });
    } catch {
      throw new TeacherServiceError(
        503,
        'تغيير اسم المستخدم الذري يتطلب تفعيل مفاتيح Firebase Admin (FIREBASE_ADMIN_CLIENT_EMAIL وFIREBASE_ADMIN_PRIVATE_KEY) على الخادم.'
      );
    }
  }

  const docPath = profilePath(tenant.id, teacher.id);
  const currentDoc = await adminStore.getDocument<TeacherProfile>(docPath);
  if (!currentDoc.exists) {
    throw new TeacherServiceError(404, 'ملف المعلم غير موجود');
  }
  const current = normalizeTeacherProfile(currentDoc.data);
  if (!current.active || current.tenantId !== tenant.id) {
    throw new TeacherServiceError(403, 'حساب المعلم غير نشط');
  }

  const oldUsername = current.login?.mode === 'username' ? current.login.username.trim().toLowerCase() : null;
  if (oldUsername === newUsername) {
    throw new TeacherServiceError(400, 'اسم المستخدم الجديد مطابق للحالي بالفعل');
  }

  const [existingUsernameDoc, tenantTeachers, nextSyntheticKeyDoc] = await Promise.all([
    adminStore.getDocument<{ uid?: string; teacherId?: string; tenantId?: string }>(`system_usernames/${newUsername}`),
    adminStore.queryCollection<TeacherProfile>('teacher_profiles', [{ fieldPath: 'tenantId', op: 'EQUAL', value: tenant.id }]),
    adminStore.getDocument<LoginLink>(await loginPath(tenant, 'username', teacherPasswordEmail(tenant.slug, newUsername))),
  ]);

  if (existingUsernameDoc.exists && existingUsernameDoc.data.uid !== token.uid) {
    throw new TeacherServiceError(409, 'اسم المستخدم مستخدم في حساب آخر بالفعل. اختر اسمًا مختلفًا.');
  }

  const duplicateInTenant = tenantTeachers.some((row) => {
    const p = normalizeTeacherProfile(row.data);
    return p.id !== teacher.id && p.login?.mode === 'username' && p.login.username.trim().toLowerCase() === newUsername;
  });
  if (duplicateInTenant || (nextSyntheticKeyDoc.exists && nextSyntheticKeyDoc.data.uid !== token.uid)) {
    throw new TeacherServiceError(409, 'اسم المستخدم مستخدم لمعلم آخر داخل السنتر.');
  }

  const authEmail =
    current.authEmail?.trim().toLowerCase() ||
    token.email?.trim().toLowerCase() ||
    teacherPasswordEmail(tenant.slug, oldUsername || newUsername);
  const now = new Date().toISOString();

  const updatedProfile: TeacherProfile = {
    ...current,
    authEmail,
    login: { mode: 'username', username: newUsername },
    version: current.version + 1,
    updatedAt: now,
  };

  const writes: FirestoreWriteOperation[] = [
    {
      type: 'set',
      documentPath: `system_usernames/${newUsername}`,
      currentDocument: existingUsernameDoc.exists ? { updateTime: existingUsernameDoc.updateTime } : { exists: false },
      data: {
        username: newUsername,
        email: authEmail,
        uid: token.uid,
        teacherId: teacher.id,
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
        updatedAt: now,
      },
    },
    {
      type: 'set',
      documentPath: docPath,
      currentDocument: currentDoc.updateTime ? { updateTime: currentDoc.updateTime } : undefined,
      data: { ...updatedProfile },
    },
  ];

  if (oldUsername && oldUsername !== newUsername) {
    const oldUsernameDoc = await adminStore.getDocument<{ uid?: string; teacherId?: string }>(
      `system_usernames/${oldUsername}`
    );
    if (
      oldUsernameDoc.exists &&
      (oldUsernameDoc.data.uid === token.uid || oldUsernameDoc.data.teacherId === teacher.id)
    ) {
      writes.push({
        type: 'delete',
        documentPath: `system_usernames/${oldUsername}`,
        currentDocument: oldUsernameDoc.updateTime ? { updateTime: oldUsernameDoc.updateTime } : undefined,
      });
    }
  }

  const userSnap = await adminStore.getDocument<Record<string, unknown>>(`users/${token.uid}`);
  if (userSnap.exists) {
    writes.push({
      type: 'set',
      documentPath: `users/${token.uid}`,
      data: {
        ...userSnap.data,
        username: newUsername,
        updatedAt: now,
      },
    });
  }

  const membershipSnap = await adminStore.getDocument<Record<string, unknown>>(`staff_memberships/${token.uid}`);
  if (membershipSnap.exists) {
    writes.push({
      type: 'set',
      documentPath: `staff_memberships/${token.uid}`,
      data: {
        ...membershipSnap.data,
        email: authEmail,
      },
    });
  }

  await adminStore.commit(writes);
  return { username: newUsername, uid: token.uid, profile: updatedProfile };
}

export async function syncLinkedGoogleAccount(
  context: TeacherServiceContext,
  teacher: TeacherProfile,
  token: VerifiedFirebaseToken,
  googleEmailInput?: string,
  options?: { adminStore?: ILessonScoreStore }
): Promise<{ linkedGoogleEmail: string; uid: string; profile: TeacherProfile }> {
  const { tenant, store } = context;
  const firebaseIdentities = (token.rawClaims?.firebase as { identities?: Record<string, unknown> } | undefined)?.identities;
  const googleEmails = Array.isArray(firebaseIdentities?.['google.com'])
    ? (firebaseIdentities['google.com'] as string[])
    : [];
  const verifiedGoogleEmail = (
    googleEmails[0] ||
    (token.emailVerified && googleEmailInput ? googleEmailInput : '') ||
    (token.emailVerified && token.email && !token.email.endsWith('.invalid') ? token.email : '')
  )
    .trim()
    .toLowerCase();

  if (!verifiedGoogleEmail) {
    throw new TeacherServiceError(400, 'تعذّر التحقق من بريد Google المرتبط بهذا الحساب.');
  }

  const dbStore = options?.adminStore ?? store;
  const docPath = profilePath(tenant.id, teacher.id);
  const currentDoc = await dbStore.getDocument<TeacherProfile>(docPath);
  if (!currentDoc.exists) {
    throw new TeacherServiceError(404, 'ملف المعلم غير موجود');
  }
  const current = normalizeTeacherProfile(currentDoc.data);
  if (!current.active || current.tenantId !== tenant.id) {
    throw new TeacherServiceError(403, 'حساب المعلم غير نشط');
  }

  const googleKeyPath = await loginPath(tenant, 'google', verifiedGoogleEmail);
  const existingGoogleLink = await dbStore.getDocument<LoginLink>(googleKeyPath);
  if (
    existingGoogleLink.exists &&
    existingGoogleLink.data.teacherId !== teacher.id &&
    existingGoogleLink.data.uid !== token.uid
  ) {
    throw new TeacherServiceError(409, 'حساب Google هذا مرتبط بالفعل بمعلم آخر.');
  }

  const now = new Date().toISOString();
  const updatedProfile: TeacherProfile = {
    ...current,
    linkedGoogleEmail: verifiedGoogleEmail,
    email: current.email ?? verifiedGoogleEmail,
    version: current.version + 1,
    updatedAt: now,
  };

  const writes: FirestoreWriteOperation[] = [
    {
      type: 'set',
      documentPath: docPath,
      currentDocument: currentDoc.updateTime ? { updateTime: currentDoc.updateTime } : undefined,
      data: { ...updatedProfile },
    },
  ];

  // If adminStore available, also persist google login key & users/{uid} link
  try {
    const adminStore =
      options?.adminStore ??
      (await createServerFirestoreStore({ callerIdToken: '', requireServiceAccount: true }).catch(() => null));
    if (adminStore) {
      const adminWrites: FirestoreWriteOperation[] = [
        ...writes,
        {
          type: 'set',
          documentPath: googleKeyPath,
          data: { teacherId: teacher.id, tenantId: tenant.id, uid: token.uid },
        },
      ];
      const userSnap = await adminStore.getDocument<Record<string, unknown>>(`users/${token.uid}`);
      if (userSnap.exists) {
        adminWrites.push({
          type: 'set',
          documentPath: `users/${token.uid}`,
          data: {
            ...userSnap.data,
            email: userSnap.data.email || verifiedGoogleEmail,
            linkedGoogleEmail: verifiedGoogleEmail,
            updatedAt: now,
          },
        });
      }
      await adminStore.commit(adminWrites);
      return { linkedGoogleEmail: verifiedGoogleEmail, uid: token.uid, profile: updatedProfile };
    }
  } catch {
    // Fallback to callerIdToken commit on teacher_profiles below
  }

  await dbStore.commit(writes);
  return { linkedGoogleEmail: verifiedGoogleEmail, uid: token.uid, profile: updatedProfile };
}

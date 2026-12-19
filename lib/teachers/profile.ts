import { z } from 'zod';
import { getGradeNameArabic, getStageNameArabic } from '@/lib/materials/taxonomy';
import { groupPricingSchema, normalizeGroupPricing } from '@/lib/timetable/group-schedule';
import type { EducationalStage, Group, Subject, User } from '@/lib/dal/types';

export const TEACHER_PERMISSIONS = {
  viewAccount: 'الاطلاع على كشف حساباته',
  publishForum: 'نشر منشور في المنتدى الداخلي',
  viewSchedule: 'الاطلاع على جدول السنتر',
  requestExtraSession: 'طلب محاضرة إضافية خلال الأسبوع',
  viewStudents: 'الاطلاع على الطلاب',
  viewStudentDetails: 'الاطلاع على بيانات الطلاب',
} as const;

export const TEACHER_TABS = {
  account: { label: 'كشف الحساب', permission: 'viewAccount' },
  schedule: { label: 'جدول السنتر', permission: 'viewSchedule' },
  students: { label: 'الطلاب', permission: 'viewStudents' },
  extraSession: { label: 'طلب محاضرة إضافية', permission: 'requestExtraSession' },
  forum: { label: 'المنتدى الداخلي', permission: 'publishForum' },
  materials: { label: 'المذكرات والملازم', permission: 'viewSchedule' },
  exams: { label: 'الامتحانات', permission: 'viewStudents' },
  profile: { label: 'الملف الشخصي', permission: 'viewAccount' },
} as const;

export type TeacherPermission = keyof typeof TEACHER_PERMISSIONS;
export type TeacherTab = keyof typeof TEACHER_TABS;
export const teacherPermissions = Object.keys(TEACHER_PERMISSIONS) as TeacherPermission[];
export const teacherTabs = Object.keys(TEACHER_TABS) as TeacherTab[];

export const LEGACY_TEACHER_MODELS = {
  center: 'نظام السنتر — متوسط الحضور',
  fixed_session: 'أجر ثابت للحصة',
  private: 'نظام البرايفت — نسبة مئوية',
  per_attendee: 'أجر ثابت لكل طالب حاضر في الحصة',
} as const;

const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/, 'المعرّف غير صالح');
export const teacherIdSchema = key;

export function normalizeDigits(value: string): string {
  return value.replace(/[٠-٩]/g, char => String(char.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, char => String(char.charCodeAt(0) - 0x6f0));
}

const phone = z.string().transform(value => normalizeDigits(value).replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^\+?\d{7,15}$/, 'اكتب رقم هاتف صحيح'));

const legacyPricingSchema = z.object({
  model: z.enum(['center', 'fixed_session', 'private', 'per_attendee']),
  value: z.number().finite().min(0, 'القيمة لازم تكون صفر أو أكثر').max(1000000)
    .refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 0.000001, 'استخدم رقمًا بمنزلتين عشريتين كحد أقصى'),
}).refine(contract => contract.model !== 'private' || contract.value <= 100, 'نسبة المعلم من صفر إلى 100');

const contractLevel = z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/, 'اختر مرحلة أو صفًا');
const contractSchema = z.union([
  groupPricingSchema.transform(normalizeGroupPricing).and(z.object({ level: contractLevel, previousPricing: legacyPricingSchema.optional() })),
  legacyPricingSchema.and(z.object({ level: contractLevel })),
]);

const loginSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('username'), username: z.string().trim().toLowerCase().regex(usernamePattern, 'اسم المستخدم من 3 إلى 32 حرفًا إنجليزيًا أو رقمًا') }),
  z.object({ mode: z.literal('google'), email: z.string().trim().toLowerCase().email('اكتب بريد Google صحيح').max(254) }),
]);

export const RESERVED_TEACHER_USERNAMES = new Set([
  'admin',
  'administrator',
  'owner',
  'root',
  'system',
  'support',
  'staff',
  'api',
  'auth',
  'login',
  'logout',
  'teacher',
  'teachers',
  'student',
  'students',
  'parent',
  'parents',
  'center',
  'null',
  'undefined',
]);

export const FORBIDDEN_TEACHER_SELF_FIELDS = [
  'role',
  'permissions',
  'tabs',
  'contracts',
  'active',
  'isActive',
  'login',
  'tenantId',
  'id',
  'uid',
  'groupIds',
  'groups',
  'rate',
  'salary',
  'percentage',
  'accounting',
] as const;

const avatarUrlSchema = z
  .string()
  .trim()
  .max(2048, 'رابط الصورة طويل جداً')
  .refine(
    (val) => val.startsWith('/api/media/') || /^https:\/\/[^\s]+$/i.test(val),
    'رابط الصورة غير صالح'
  );

const emailOptionalSchema = z
  .union([
    z.literal(''),
    z.null(),
    z.string().trim().toLowerCase().email('اكتب بريدًا إلكترونيًا صحيحًا').max(160),
  ])
  .transform((val) => (val && val.trim() ? val.trim().toLowerCase() : null));

const bioOptionalSchema = z
  .union([z.literal(''), z.null(), z.string().trim().max(1000, 'النبذة التعريفية لا تتجاوز 1000 حرف')])
  .transform((val) => (val && val.trim() ? val.trim() : null));

export const teacherInputSchema = z.object({
  fullName: z.string().trim().min(1, 'اسم المعلم مطلوب').max(100),
  phone: phone,
  phone2: z.union([z.literal(''), phone]),
  avatarData: z.string().max(90000).regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/, 'صورة المعلم غير صالحة').nullable(),
  avatarUrl: avatarUrlSchema.nullable().optional(),
  email: emailOptionalSchema.optional(),
  bio: bioOptionalSchema.optional(),
  stages: z.array(key).max(30).transform((items) => [...new Set(items)]).optional(),
  specialties: z.array(z.string().trim().min(1).max(80)).max(30).transform((items) => [...new Set(items)]).optional(),
  contracts: z.array(contractSchema).max(100)
    .refine(items => new Set(items.map(item => item.level)).size === items.length, 'اختر كل مرحلة أو صف مرة واحدة'),
  subjectIds: z.array(key).max(100).transform(items => [...new Set(items)]),
  login: loginSchema.nullable(),
  permissions: z.array(z.enum(['viewAccount', 'publishForum', 'viewSchedule', 'requestExtraSession', 'viewStudents', 'viewStudentDetails'])).max(6)
    .transform(items => [...new Set(items)]),
  tabs: z.array(z.enum(['account', 'schedule', 'students', 'extraSession', 'forum', 'materials', 'exams', 'profile'])).max(10)
    .transform(items => [...new Set(items)]),
}).superRefine((input, ctx) => {
  if (input.phone2 && input.phone2 === input.phone) {
    ctx.addIssue({ code: 'custom', path: ['phone2'], message: 'رقم الهاتف الثاني لازم يكون مختلفًا' });
  }
  if (input.permissions.includes('viewStudentDetails') && !input.permissions.includes('viewStudents')) {
    ctx.addIssue({ code: 'custom', path: ['permissions'], message: 'فعّل الاطلاع على الطلاب أولًا' });
  }
});

export const teacherSelfProfileSchema = z
  .object({
    fullName: z.string().trim().min(2, 'الاسم الكامل يجب أن يكون حرفين على الأقل').max(100),
    phone: phone,
    phone2: z.union([z.literal(''), phone]).optional().default(''),
    email: emailOptionalSchema.optional(),
    bio: bioOptionalSchema.optional(),
    stages: z.array(key).max(30).transform((items) => [...new Set(items)]).default([]),
    subjectIds: z.array(key).max(100).transform((items) => [...new Set(items)]).default([]),
    specialties: z
      .array(z.string().trim().min(1, 'التخصص غير صالح').max(80))
      .max(30)
      .transform((items) => [...new Set(items)])
      .default([]),
    version: z.number().int().min(0).optional(),
  })
  .superRefine((input, ctx) => {
    if (input.phone2 && input.phone2 === input.phone) {
      ctx.addIssue({ code: 'custom', path: ['phone2'], message: 'رقم الهاتف الإضافي لازم يكون مختلفًا عن الأساسي' });
    }
  });

export type TeacherSelfProfileInput = z.output<typeof teacherSelfProfileSchema>;

export const teacherUsernameChangeSchema = z.object({
  newUsername: z
    .string()
    .trim()
    .toLowerCase()
    .regex(usernamePattern, 'اسم المستخدم من 3 إلى 32 حرفًا إنجليزيًا أو رقمًا أو (_) أو (.) أو (-)')
    .refine((val) => !RESERVED_TEACHER_USERNAMES.has(val), 'اسم المستخدم محجوز للنظام، اختر اسمًا آخر'),
  currentPassword: z.string().min(1).max(128).optional(),
});

export type TeacherInput = z.output<typeof teacherInputSchema>;
export type TeacherContract = TeacherInput['contracts'][number];
export type LegacyTeacherContract = Extract<TeacherContract, { value: number }>;
export type TeacherLogin = NonNullable<TeacherInput['login']>;

export interface TeacherProfile extends TeacherInput {
  id: string;
  tenantId: string;
  active: boolean;
  version: number;
  updatedAt: string;
  authEmail?: string | null;
  linkedGoogleEmail?: string | null;
}

export interface ExtraSessionRequest {
  id: string;
  teacherId: string;
  teacherName: string;
  tenantId: string;
  groupId: string;
  groupName: string;
  date: string;
  time: string;
  note: string;
  createdAt: string;
}

export const extraSessionSchema = z.object({
  id: key,
  groupId: key,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  note: z.string().trim().max(400),
});

export const emptyTeacherInput: TeacherInput = {
  fullName: '', phone: '', phone2: '', avatarData: null, contracts: [], subjectIds: [],
  login: null, permissions: [], tabs: teacherTabs,
};

export function normalizeTeacherProfile(
  raw: Partial<TeacherProfile> & { subjects?: string[]; stages?: string[]; uid?: string }
): TeacherProfile {
  const subjectIds = Array.isArray(raw.subjectIds)
    ? raw.subjectIds
    : Array.isArray(raw.subjects)
      ? raw.subjects
      : [];
  const contracts = Array.isArray(raw.contracts) ? raw.contracts : [];
  const permissions = Array.isArray(raw.permissions) ? raw.permissions : [];
  const tabs = Array.isArray(raw.tabs) ? raw.tabs : teacherTabs;

  return {
    id: raw.id || '',
    tenantId: raw.tenantId || '',
    fullName: raw.fullName || 'معلم',
    phone: raw.phone || '',
    phone2: raw.phone2 || '',
    avatarData: raw.avatarData ?? null,
    ...(raw.avatarUrl !== undefined ? { avatarUrl: raw.avatarUrl ?? null } : {}),
    ...(raw.email !== undefined ? { email: raw.email ?? null } : {}),
    ...(raw.bio !== undefined ? { bio: raw.bio ?? null } : {}),
    ...(Array.isArray(raw.stages) ? { stages: raw.stages } : {}),
    ...(Array.isArray(raw.specialties) ? { specialties: raw.specialties } : {}),
    ...(raw.authEmail !== undefined ? { authEmail: raw.authEmail ?? null } : {}),
    ...(raw.linkedGoogleEmail !== undefined ? { linkedGoogleEmail: raw.linkedGoogleEmail ?? null } : {}),
    contracts,
    subjectIds,
    login: raw.login ?? null,
    permissions,
    tabs,
    active: raw.active !== false,
    version: typeof raw.version === 'number' ? raw.version : 0,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

export function teacherInputFrom(profile?: TeacherProfile, teacher?: User, groups: Group[] = []): TeacherInput {
  if (profile) {
    const normalized = normalizeTeacherProfile(profile);
    const { fullName, phone, phone2, avatarData, contracts, subjectIds, login, permissions, tabs } = normalized;
    return { fullName, phone, phone2, avatarData, contracts, subjectIds, login, permissions, tabs };
  }

  return {
    ...emptyTeacherInput,
    fullName: teacher?.fullName ?? '',
    phone: teacher?.phone ?? '',
    subjectIds: [...new Set(groups.filter(group => group.teacherId === teacher?.id).map(group => group.subjectId))],
  };
}

export function describeTeacherLevel(level: string, stages: EducationalStage[]) {
  return stages.find(stage => stage.id === level)?.nameAr ??
    stages.flatMap(stage => stage.grades).find(grade => grade.id === level)?.nameAr ??
    getGradeNameArabic(getStageNameArabic(level));
}

export function matchTeacherContract<T extends TeacherContract>(contracts: T[], subject?: Pick<Subject, 'stage' | 'grade'>) {
  if (!subject) return undefined;
  return contracts.find(contract => contract.level === subject.grade) ??
    contracts.find(contract => contract.level === subject.stage);
}

export function matchLegacyTeacherContract(contracts: TeacherContract[], subject?: Subject) {
  return matchTeacherContract(contracts.flatMap(contract => 'value' in contract ? [contract] :
    contract.previousPricing ? [{ ...contract.previousPricing, level: contract.level }] : []), subject);
}

export function invalidTeacherLevel(contracts: TeacherContract[], stages: EducationalStage[], previous: TeacherContract[] = []) {
  const levels = new Set(stages.flatMap(stage => [stage.id, ...stage.grades.map(grade => grade.id)]));
  for (const contract of previous) levels.add(contract.level);
  return contracts.some(contract => !levels.has(contract.level));
}

export function canUseTeacherTab(profile: TeacherProfile, tab: TeacherTab) {
  const tabs = Array.isArray(profile.tabs) ? profile.tabs : [];
  const permissions = Array.isArray(profile.permissions) ? profile.permissions : [];
  return profile.active && tabs.includes(tab) && permissions.includes(TEACHER_TABS[tab].permission);
}

export function teacherPasswordEmail(centerSlug: string, username: string) {
  return `${username.trim().toLowerCase()}+${centerSlug}@teachers.yalla-center.invalid`;
}

export function teacherProfileUser(profile: TeacherProfile, base?: User): User {
  const normalized = normalizeTeacherProfile(profile);
  return {
    ...base, id: normalized.id, tenantId: normalized.tenantId, role: 'TEACHER',
    fullName: normalized.fullName, phone: normalized.phone, avatarUrl: normalized.avatarData ?? base?.avatarUrl,
    email: normalized.login?.mode === 'google' ? normalized.login.email : undefined,
    balanceDue: base?.balanceDue ?? 0, isActive: normalized.active,
    createdAt: base?.createdAt ?? normalized.updatedAt, updatedAt: normalized.updatedAt,
  };
}

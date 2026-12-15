import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDataProvider } from '@/lib/dal/factory';
import { loadGroupProvider } from '@/lib/firebase/group-service';
import { cairoClock } from '@/lib/attendance/reception';
import {
  createServerFirestoreStore, extractBearerToken, FirebaseAuthError, FirestoreHttpError, verifyFirebaseIdToken,
} from '@/lib/firebase/server';
import {
  archiveTeacherProfile, assertTeacherManager, getSignedInTeacher, listExtraSessionRequests,
  listTeacherProfiles, readTeacherPortal, saveTeacherProfile, submitTeacherExtraSession, TeacherServiceError,
} from '@/lib/firebase/teacher-service';
import { extraSessionSchema, teacherIdSchema, teacherInputSchema } from '@/lib/teachers/profile';
import { recordAuditLog } from '@/lib/firebase/audit-service';

export const dynamic = 'force-dynamic';
type Params = { params: { centerSlug: string } | Promise<{ centerSlug: string }> };

const mutation = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save'), id: teacherIdSchema, version: z.number().int().min(0),
    input: teacherInputSchema, password: z.string().max(128).optional(),
  }),
  z.object({ action: z.literal('archive'), id: teacherIdSchema, version: z.number().int().min(0) }),
  z.object({ action: z.literal('extraSession'), request: extraSessionSchema }),
]);

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function authorize(req: NextRequest, centerSlug: string) {
  const idToken = extractBearerToken(req.headers.get('authorization'));
  if (!idToken) throw new FirebaseAuthError(401, 'سجّل الدخول بحساب Firebase للمتابعة');
  const token = await verifyFirebaseIdToken(idToken);
  if (token.uid.includes('/')) throw new FirebaseAuthError(401, 'معرّف الحساب غير صالح');
  const dal = getDataProvider(idToken);
  const tenant = await dal.getTenantBySlug(centerSlug);
  if (!tenant?.isActive) throw new TeacherServiceError(404, 'السنتر غير متاح');
  const store = await createServerFirestoreStore({ callerIdToken: idToken, requireServiceAccount: false });
  return { idToken, token, context: { dal, tenant, store } };
}

function errorReply(error: unknown) {
  if (error instanceof FirebaseAuthError || error instanceof TeacherServiceError) {
    return reply({ message: error.message }, error.status);
  }
  if (error instanceof FirestoreHttpError) {
    if ([409, 412].includes(error.status) || ['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'ABORTED'].includes(error.code ?? '')) {
      return reply({ message: 'تم تعديل البيانات أثناء الحفظ. يرجى تحديث القائمة والمحاولة مرة أخرى.' }, 409);
    }
    if (error.status === 403) {
      const hasServiceAccount = Boolean(
        process.env.FIREBASE_ADMIN_CLIENT_EMAIL?.trim() && process.env.FIREBASE_ADMIN_PRIVATE_KEY?.trim()
      );
      const detail = hasServiceAccount
        ? 'حساب خدمة Firebase يحتاج صلاحية الوصول لقاعدة بيانات المعلمين (Cloud Datastore User)'
        : 'يتطلب حفظ المعلم تهيئة حساب خدمة Firebase (FIREBASE_ADMIN_PRIVATE_KEY / FIREBASE_ADMIN_CLIENT_EMAIL) أو تسجيل حساب مدير السنتر في staff_memberships';
      return reply({ message: detail }, 503);
    }
  }
  return reply({ message: 'تعذّر الاتصال بخدمة شؤون المعلمين' }, 503);
}

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { token, context } = await authorize(req, centerSlug);
    const view = req.nextUrl.searchParams.get('view');

    if (view === 'portal') {
      const [currentYear, currentMonth] = cairoClock().split('-').map(Number);
      const month = Number(req.nextUrl.searchParams.get('month') || currentMonth);
      const year = Number(req.nextUrl.searchParams.get('year') || currentYear);
      const weekStart = req.nextUrl.searchParams.get('weekStart') || undefined;
      const previewTeacherId = req.nextUrl.searchParams.get('teacherId')?.trim() || undefined;
      if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > 2100) {
        throw new TeacherServiceError(400, 'يرجى اختيار شهر وسنة صالحين.');
      }

      const portalDal = await loadGroupProvider(context.store, context.tenant, context.dal);
      try {
        const teacher = await getSignedInTeacher(context, token);
        return reply({
          portal: await readTeacherPortal(
            { ...context, dal: portalDal },
            teacher,
            month,
            year,
            { teacherUid: token.uid, teacherEmail: token.email, weekStart }
          ),
          isPreview: false,
          tenantName: context.tenant.nameAr,
        });
      } catch (teacherErr) {
        try {
          await assertTeacherManager(context.store, token.uid, context.tenant.id, false, token.email, token.rawClaims);
        } catch {
          return reply(
            {
              message:
                teacherErr instanceof TeacherServiceError
                  ? teacherErr.message
                  : 'هذا الحساب غير مسجل كمعلم في هذا السنتر. يرجى تسجيل الدخول بحساب معلم معتمد.',
              tenantName: context.tenant.nameAr,
            },
            403
          );
        }

        const allProfiles = await listTeacherProfiles(context);
        const activeProfiles = allProfiles.filter((p) => p.active);
        const pool = activeProfiles.length > 0 ? activeProfiles : allProfiles;
        const selectedTeacher =
          (previewTeacherId ? pool.find((p) => p.id === previewTeacherId) : undefined) ?? pool[0] ?? null;

        if (!selectedTeacher) {
          return reply({
            portal: null,
            isPreview: true,
            previewTeachers: [],
            selectedTeacherId: null,
            tenantName: context.tenant.nameAr,
            message: 'لا يوجد معلمون مسجلون في هذا السنتر للمعاينة بعد.',
          });
        }

        return reply({
          portal: await readTeacherPortal(
            { ...context, dal: portalDal },
            selectedTeacher,
            month,
            year,
            { weekStart }
          ),
          isPreview: true,
          previewTeachers: pool.map((p) => ({ id: p.id, fullName: p.fullName })),
          selectedTeacherId: selectedTeacher.id,
          tenantName: context.tenant.nameAr,
        });
      }
    }

    await assertTeacherManager(context.store, token.uid, context.tenant.id, view === 'contracts', token.email, token.rawClaims);
    const profiles = await listTeacherProfiles(context);
    if (view === 'contracts') {
      return reply({ profiles: profiles.map(({ id, tenantId, fullName, phone, active, contracts }) =>
        ({ id, tenantId, fullName, phone, active, contracts })) });
    }
    return reply({ profiles, requests: await listExtraSessionRequests(context) });
  } catch (error) {
    return errorReply(error);
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { idToken, token, context } = await authorize(req, centerSlug);
    const body = mutation.safeParse(await req.json().catch(() => null));
    if (!body.success) return reply({ message: body.error.issues[0].message }, 400);
    const input = body.data;

    if (input.action === 'extraSession') {
      const teacher = await getSignedInTeacher(context, token);
      return reply({ request: await submitTeacherExtraSession({ ...context, dal: await loadGroupProvider(context.store, context.tenant, context.dal) }, teacher, input.request) });
    }
    await assertTeacherManager(context.store, token.uid, context.tenant.id, false, token.email, token.rawClaims);
    const userAgent = req.headers.get('user-agent') || 'unknown';
    const actorRole = typeof token.rawClaims?.role === 'string' ? token.rawClaims.role : 'CENTER_ADMIN';
    if (input.action === 'archive') {
      const archived = await archiveTeacherProfile(context, input.id, input.version);
      await recordAuditLog(context.store, {
        tenantId: context.tenant.id,
        actorUid: token.uid,
        actorRole,
        actorName: token.name || token.email,
        action: 'TEACHER_ARCHIVE',
        targetType: 'teacher',
        targetId: archived.id,
        after: { fullName: archived.fullName, active: archived.active },
        userAgent,
      }).catch(() => {});
      return reply({ profile: archived });
    }
    const saved = await saveTeacherProfile(
      context,
      input.id,
      input.version,
      input.input,
      input.password,
      undefined,
      { uid: token.uid, idToken }
    );
    await recordAuditLog(context.store, {
      tenantId: context.tenant.id,
      actorUid: token.uid,
      actorRole,
      actorName: token.name || token.email,
      action: input.version === 0 ? 'TEACHER_CREATE' : 'TEACHER_UPDATE',
      targetType: 'teacher',
      targetId: saved.id,
      after: {
        fullName: saved.fullName,
        permissions: saved.permissions,
        tabs: saved.tabs,
        active: saved.active,
      },
      userAgent,
    }).catch(() => {});
    return reply({ profile: saved });
  } catch (error) {
    return errorReply(error);
  }
}

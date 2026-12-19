import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  verifyFirebaseIdToken,
} from '@/lib/firebase/server';
import {
  getSignedInTeacher,
  TeacherServiceError,
  updateTeacherSelfProfile,
} from '@/lib/firebase/teacher-service';

export const dynamic = 'force-dynamic';

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function handleError(err: unknown) {
  if (err instanceof FirebaseAuthError) return reply({ success: false, error: err.message }, err.status);
  if (err instanceof TeacherServiceError) return reply({ success: false, error: err.message }, err.status);
  return reply({ success: false, error: 'تعذّر تحديث بيانات الملف الشخصي' }, 500);
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ centerSlug: string }> | { centerSlug: string } }
) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const idToken = extractBearerToken(req.headers.get('authorization'));
    if (!idToken) throw new FirebaseAuthError(401, 'سجّل الدخول بحساب Firebase للمتابعة');
    const token = await verifyFirebaseIdToken(idToken);
    const dal = getDataProvider(idToken);
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) throw new TeacherServiceError(404, 'السنتر غير متاح');
    const store = await createServerFirestoreStore({ callerIdToken: idToken, requireServiceAccount: false });
    const context = { dal, tenant, store };
    const teacher = await getSignedInTeacher(context, token);
    const rawBody = (await req.json()) as Record<string, unknown>;
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      throw new TeacherServiceError(400, 'بيانات الطلب غير صالحة');
    }

    const updated = await updateTeacherSelfProfile(context, teacher, token, rawBody);
    return reply({
      success: true,
      profile: {
        id: updated.id,
        fullName: updated.fullName,
        phone: updated.phone,
        phone2: updated.phone2,
        email: updated.email ?? null,
        bio: updated.bio ?? null,
        stages: updated.stages ?? [],
        subjectIds: updated.subjectIds,
        specialties: updated.specialties ?? [],
        avatarUrl: updated.avatarUrl ?? updated.avatarData ?? null,
        version: updated.version,
        updatedAt: updated.updatedAt,
      },
    });
  } catch (err) {
    return handleError(err);
  }
}

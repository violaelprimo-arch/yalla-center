import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  verifyFirebaseIdToken,
} from '@/lib/firebase/server';
import {
  changeTeacherUsername,
  getSignedInTeacher,
  syncLinkedGoogleAccount,
  TeacherServiceError,
} from '@/lib/firebase/teacher-service';

export const dynamic = 'force-dynamic';

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function handleError(err: unknown) {
  if (err instanceof FirebaseAuthError) return reply({ success: false, error: err.message }, err.status);
  if (err instanceof TeacherServiceError) return reply({ success: false, error: err.message }, err.status);
  return reply({ success: false, error: 'تعذّر تنفيذ إعداد الحساب الأمني' }, 500);
}

export async function POST(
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

    const body = (await req.json()) as Record<string, unknown>;
    if (!body || typeof body !== 'object') {
      throw new TeacherServiceError(400, 'بيانات الطلب غير صالحة');
    }

    if (body.action === 'changeUsername') {
      const result = await changeTeacherUsername(context, teacher, token, body);
      return reply({
        success: true,
        username: result.username,
        uid: result.uid,
        version: result.profile.version,
        updatedAt: result.profile.updatedAt,
      });
    }

    if (body.action === 'syncGoogleLink') {
      const googleEmail = typeof body.googleEmail === 'string' ? body.googleEmail : undefined;
      const result = await syncLinkedGoogleAccount(context, teacher, token, googleEmail);
      return reply({
        success: true,
        linkedGoogleEmail: result.linkedGoogleEmail,
        uid: result.uid,
        version: result.profile.version,
        updatedAt: result.profile.updatedAt,
      });
    }

    throw new TeacherServiceError(400, 'الإجراء الأمني المطلوب غير معروف');
  } catch (err) {
    return handleError(err);
  }
}

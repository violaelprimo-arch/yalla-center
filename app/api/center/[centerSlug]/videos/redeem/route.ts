import { studentAudience } from '@/lib/videos/student-audience';
import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  authorizeVideoUser,
  resolveRequestAuthorization,
  redeemVideoActivationCode,
  VideoServiceError,
} from '@/lib/firebase/video-service';

export const dynamic = 'force-dynamic';
type Params = { params: { centerSlug: string } | Promise<{ centerSlug: string }> };

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function failure(cause: unknown) {
  if (cause instanceof VideoServiceError) {
    return reply({ error: cause.message }, cause.statusCode);
  }
  const message = cause instanceof Error ? cause.message : 'تعذّر تفعيل الكود';
  return reply({ error: message }, 500);
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const dal = getDataProvider();
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) return reply({ error: 'السنتر غير متاح' }, 404);

    const authHeader = resolveRequestAuthorization(req);
    const { store, uid, email, role } = await authorizeVideoUser(authHeader, tenant.id);

    const body = await req.json().catch(() => null);
    if (!body || !body.code) {
      return reply({ error: 'يرجى إدخال كود التفعيل' }, 400);
    }

    if (role !== 'STUDENT') return reply({ error: 'يلزم حساب طالب' }, 403);
    const allowed = await studentAudience(authHeader, tenant.id, uid, email);

    const studentName = body.studentName || email || 'طالب';
    const result = await redeemVideoActivationCode(store, tenant.id, uid, studentName, String(body.code), allowed);

    return reply({
      success: true,
      message: 'تم تفعيل كود المشاهدة بنجاح',
      entitlement: result.entitlement,
      video: result.video,
    });
  } catch (cause) {
    return failure(cause);
  }
}

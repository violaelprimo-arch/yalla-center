import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  authorizeVideoUser,
  resolveRequestAuthorization,
  generateVideoActivationCodes,
  listVideoActivationCodes,
  revokeVideoActivationCode,
  getVideoById,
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
  const message = cause instanceof Error ? cause.message : 'تعذّر إتمام عملية أكواد التفعيل';
  return reply({ error: message }, 500);
}

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const dal = getDataProvider();
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) return reply({ error: 'السنتر غير متاح' }, 404);

    const authHeader = resolveRequestAuthorization(req);
    const { store, role, isStaff } = await authorizeVideoUser(authHeader, tenant.id);

    if (role !== 'TEACHER' && role !== 'CENTER_ADMIN' && role !== 'PLATFORM_OWNER' && !isStaff) {
      return reply({ error: 'صلاحية استعراض الأكواد غير ممنوحة' }, 403);
    }

    const videoId = req.nextUrl.searchParams.get('videoId') || undefined;
    const codes = await listVideoActivationCodes(store, tenant.id, videoId);

    // Hide secure codeHash in response, return only codePrefix and operational metadata
    const sanitized = codes.map((c) => ({
      id: c.id,
      videoId: c.videoId,
      videoTitle: c.videoTitle,
      codePrefix: c.codePrefix,
      status: c.status,
      maxUses: c.maxUses,
      timesUsed: c.timesUsed,
      expiresAt: c.expiresAt,
      redeemedByStudentName: c.redeemedByStudentName,
      redeemedAt: c.redeemedAt,
      createdAt: c.createdAt,
    }));

    return reply({ success: true, codes: sanitized });
  } catch (cause) {
    return failure(cause);
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const dal = getDataProvider();
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) return reply({ error: 'السنتر غير متاح' }, 404);

    const authHeader = resolveRequestAuthorization(req);
    const { store, uid, email, role, isStaff } = await authorizeVideoUser(authHeader, tenant.id);

    if (role !== 'TEACHER' && role !== 'CENTER_ADMIN' && role !== 'PLATFORM_OWNER' && !isStaff) {
      return reply({ error: 'صلاحية توليد الأكواد غير ممنوحة' }, 403);
    }

    const body = await req.json().catch(() => null);
    if (!body || !body.videoId) {
      return reply({ error: 'معرّف الفيديو مطلوب لتوليد الأكواد' }, 400);
    }

    const video = await getVideoById(store, tenant.id, body.videoId);
    if (!video) {
      return reply({ error: 'الفيديو غير موجود' }, 404);
    }

    const count = Math.min(100, Math.max(1, Number(body.count) || 1));
    const maxUses = Math.max(1, Number(body.maxUses) || 1);
    const expiresAt = body.expiresAt || video.expirationDate;

    const teacherName = body.teacherName || email || 'المعلم';
    const codes = await generateVideoActivationCodes(
      store,
      tenant.id,
      uid,
      teacherName,
      video.id,
      video.title,
      count,
      maxUses,
      expiresAt
    );

    return reply({ success: true, codes }, 201);
  } catch (cause) {
    return failure(cause);
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const dal = getDataProvider();
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) return reply({ error: 'السنتر غير متاح' }, 404);

    const authHeader = resolveRequestAuthorization(req);
    const { store, role, isStaff } = await authorizeVideoUser(authHeader, tenant.id);

    if (role !== 'TEACHER' && role !== 'CENTER_ADMIN' && role !== 'PLATFORM_OWNER' && !isStaff) {
      return reply({ error: 'صلاحية إلغاء الأكواد غير ممنوحة' }, 403);
    }

    const codeId = req.nextUrl.searchParams.get('codeId');
    if (!codeId) return reply({ error: 'معرّف الكود مطلوب' }, 400);

    await revokeVideoActivationCode(store, tenant.id, codeId);
    return reply({ success: true, message: 'تم إلغاء صلاحية الكود بنجاح' });
  } catch (cause) {
    return failure(cause);
  }
}

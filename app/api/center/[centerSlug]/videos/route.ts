import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  authorizeVideoUser,
  resolveRequestAuthorization,
  listVideos,
  createEducationalVideo,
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
  const message = cause instanceof Error ? cause.message : 'تعذّر إتمام عملية الفيديوهات التعليمية';
  return reply({ error: message }, 500);
}

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const dal = getDataProvider();
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) {
      return reply({ error: 'السنتر غير متاح' }, 404);
    }

    const authHeader = resolveRequestAuthorization(req);
    const { store, uid, role } = await authorizeVideoUser(authHeader, tenant.id);

    const { searchParams } = req.nextUrl;
    const stage = searchParams.get('stage') || undefined;
    const grade = searchParams.get('grade') || undefined;
    const subjectId = searchParams.get('subjectId') || undefined;
    const groupId = searchParams.get('groupId') || undefined;
    const teacherId = searchParams.get('teacherId') || (role === 'TEACHER' ? uid : undefined);

    const videos = await listVideos(store, tenant.id, {
      teacherId,
      stage,
      grade,
      subjectId,
      groupId,
      publishedOnly: role === 'STUDENT' || role === 'PARENT',
    });

    return reply({ success: true, videos });
  } catch (cause) {
    return failure(cause);
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const dal = getDataProvider();
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) {
      return reply({ error: 'السنتر غير متاح' }, 404);
    }

    const authHeader = resolveRequestAuthorization(req);
    const { store, uid, email, role, isStaff } = await authorizeVideoUser(authHeader, tenant.id);

    if (role !== 'TEACHER' && role !== 'CENTER_ADMIN' && role !== 'PLATFORM_OWNER' && !isStaff) {
      return reply({ error: 'صلاحية المعلم أو إدارة السنتر مطلوبة لإضافة فيديو' }, 403);
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return reply({ error: 'بيانات غير صالحة' }, 400);
    }

    const teacherName = body.teacherName || email || 'المعلم المعتمد';
    const video = await createEducationalVideo(store, tenant.id, uid, teacherName, body);

    return reply({ success: true, video }, 201);
  } catch (cause) {
    return failure(cause);
  }
}

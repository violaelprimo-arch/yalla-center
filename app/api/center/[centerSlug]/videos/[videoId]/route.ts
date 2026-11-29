import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  authorizeVideoUser,
  resolveRequestAuthorization,
  getVideoById,
  updateEducationalVideo,
  deleteEducationalVideo,
  checkStudentVideoAccess,
  VideoServiceError,
} from '@/lib/firebase/video-service';

export const dynamic = 'force-dynamic';
type Params = {
  params: { centerSlug: string; videoId: string } | Promise<{ centerSlug: string; videoId: string }>;
};

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function failure(cause: unknown) {
  if (cause instanceof VideoServiceError) {
    return reply({ error: cause.message }, cause.statusCode);
  }
  const message = cause instanceof Error ? cause.message : 'تعذّر إتمام العملية على الفيديو';
  return reply({ error: message }, 500);
}

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug, videoId } = await Promise.resolve(params);
    const dal = getDataProvider();
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) {
      return reply({ error: 'السنتر غير متاح' }, 404);
    }

    const authHeader = resolveRequestAuthorization(req);
    const { store, uid, role } = await authorizeVideoUser(authHeader, tenant.id);

    const video = await getVideoById(store, tenant.id, videoId);
    if (!video) {
      return reply({ error: 'الفيديو غير موجود' }, 404);
    }

    // If student, check entitlement and remaining sessions
    if (role === 'STUDENT') {
      const studentGroups = req.nextUrl.searchParams.get('groupIds')?.split(',') || [];
      const accessInfo = await checkStudentVideoAccess(store, tenant.id, uid, studentGroups, video);

      return reply({
        success: true,
        video,
        access: accessInfo,
      });
    }

    return reply({ success: true, video, isOwner: video.teacherId === uid || role === 'PLATFORM_OWNER' });
  } catch (cause) {
    return failure(cause);
  }
}

export async function PUT(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug, videoId } = await Promise.resolve(params);
    const dal = getDataProvider();
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) {
      return reply({ error: 'السنتر غير متاح' }, 404);
    }

    const authHeader = resolveRequestAuthorization(req);
    const { store, uid, role, isStaff } = await authorizeVideoUser(authHeader, tenant.id);

    if (role !== 'TEACHER' && role !== 'CENTER_ADMIN' && role !== 'PLATFORM_OWNER' && !isStaff) {
      return reply({ error: 'صلاحية التعديل غير ممنوحة' }, 403);
    }

    const body = await req.json().catch(() => null);
    if (!body) return reply({ error: 'بيانات غير صالحة' }, 400);

    const canManageAll = role === 'CENTER_ADMIN' || role === 'PLATFORM_OWNER';
    const updated = await updateEducationalVideo(store, tenant.id, videoId, uid, body, canManageAll);
    return reply({ success: true, video: updated });
  } catch (cause) {
    return failure(cause);
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug, videoId } = await Promise.resolve(params);
    const dal = getDataProvider();
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) {
      return reply({ error: 'السنتر غير متاح' }, 404);
    }

    const authHeader = resolveRequestAuthorization(req);
    const { store, uid, role, isStaff } = await authorizeVideoUser(authHeader, tenant.id);

    if (role !== 'TEACHER' && role !== 'CENTER_ADMIN' && role !== 'PLATFORM_OWNER' && !isStaff) {
      return reply({ error: 'صلاحية الحذف غير ممنوحة' }, 403);
    }

    const canManageAll = role === 'CENTER_ADMIN' || role === 'PLATFORM_OWNER';
    await deleteEducationalVideo(store, tenant.id, videoId, uid, canManageAll);
    return reply({ success: true, message: 'تم حذف الفيديو بنجاح' });
  } catch (cause) {
    return failure(cause);
  }
}

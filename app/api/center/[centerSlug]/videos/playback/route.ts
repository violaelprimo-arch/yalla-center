import { studentAudience } from '@/lib/videos/student-audience';
import { getVideoById } from '@/lib/firebase/video-service';
import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  authorizeVideoUser,
  resolveRequestAuthorization,
  recordPlaybackProgress,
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
  const message = cause instanceof Error ? cause.message : 'تعذّر تسجيل تقدم المشاهدة';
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
    if (!body || !body.videoId || !body.sessionToken) {
      return reply({ error: 'بيانات الجلسة غير مكتملة' }, 400);
    }

    if (role !== 'STUDENT') return reply({ error: 'يلزم حساب طالب' }, 403);
    const allowed = await studentAudience(authHeader, tenant.id, uid, email);
    const video = await getVideoById(store, tenant.id, body.videoId);
    if (!video || !allowed(video)) return reply({ error: 'الفيديو غير متاح لهذا الطالب' }, 403);
    const studentName = body.studentName || email || 'طالب';
    const watchedSeconds = Math.max(0, Number(body.watchedSeconds) || 0);
    const totalDurationSeconds = Math.max(0, Number(body.totalDurationSeconds) || 0);

    const result = await recordPlaybackProgress(
      store,
      tenant.id,
      uid,
      studentName,
      body.videoId,
      body.sessionToken,
      watchedSeconds,
      totalDurationSeconds
    );

    return reply({
      success: true,
      counted: result.counted,
      consumedSessions: result.consumedSessions,
      remainingSessions: result.remainingSessions,
    });
  } catch (cause) {
    return failure(cause);
  }
}

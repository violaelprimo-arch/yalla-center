/**
 * Yalla Center - Cloud Firestore Educational Video Service
 * Path: lib/firebase/video-service.ts
 */

import {
  createServerFirestoreStore,
  extractBearerToken,
  hasPlatformOwnerClaim,
  resolveVerifiedMembership,
  verifyFirebaseIdToken,
  type ILessonScoreStore,
} from './server';
import type { FirestoreWriteOperation } from './firestore-rest';
import type {
  EducationalVideo,
  VideoActivationCode,
  VideoStudentEntitlement,
  VideoPlaybackSession,
  VideoCreateInput,
} from '@/lib/videos/types';
import {
  extractYouTubeVideoId,
  generateSecureActivationCode,
  hashActivationCode,
} from '@/lib/videos/youtube-utils';

export class VideoServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'VideoServiceError';
  }
}

const VIDEOS_COLLECTION = 'center_videos';
const CODES_COLLECTION = 'center_video_codes';
const ENTITLEMENTS_COLLECTION = 'center_video_entitlements';
const SESSIONS_COLLECTION = 'center_video_sessions';

export function resolveRequestAuthorization(req: {
  headers: { get(name: string): string | null };
  cookies?: { get(name: string): { value: string } | undefined };
}): string | null {
  const header = req.headers.get('authorization');
  if (header?.trim()) return header;
  const cookieToken = req.cookies?.get('yc_token')?.value?.trim();
  return cookieToken ? `Bearer ${cookieToken}` : null;
}

/**
 * Authorize caller for video management or playback.
 */
export async function authorizeVideoUser(
  authorization: string | null,
  tenantId: string
) {
  const idToken = extractBearerToken(authorization);
  if (!idToken) {
    throw new VideoServiceError(401, 'سجّل الدخول بحساب السنتر');
  }

  const { uid, email, rawClaims } = await verifyFirebaseIdToken(idToken);
  if (uid.includes('/')) {
    throw new VideoServiceError(401, 'معرّف الحساب غير صالح');
  }

  const store = await createServerFirestoreStore({
    callerIdToken: idToken,
    requireServiceAccount: false,
  });

  const membership = await resolveVerifiedMembership(store, uid, rawClaims);
  const isPlatformOwner =
    hasPlatformOwnerClaim(rawClaims) || membership?.role === 'PLATFORM_OWNER';
  const isTenantStaff = Boolean(
    membership && membership.isActive && membership.tenantId === tenantId
  );
  const role = isPlatformOwner
    ? 'PLATFORM_OWNER'
    : isTenantStaff
      ? membership!.role
      : 'STUDENT';
  if (!isPlatformOwner && !isTenantStaff) throw new VideoServiceError(403, 'الحساب غير مرتبط بهذا السنتر');
  const isStaff = isPlatformOwner || role === 'CENTER_ADMIN' || role === 'TEACHER';

  return { store, uid, email, role, isStaff };
}

/**
 * Read videos for a tenant with optional filtering.
 */
export async function listVideos(
  store: ILessonScoreStore,
  tenantId: string,
  options?: {
    teacherId?: string;
    stage?: string;
    grade?: string;
    subjectId?: string;
    groupId?: string;
    publishedOnly?: boolean;
  }
): Promise<EducationalVideo[]> {
  const filters: Array<{ fieldPath: string; op: 'EQUAL'; value: unknown }> = [
    { fieldPath: 'tenantId', op: 'EQUAL', value: tenantId },
  ];

  if (options?.teacherId) {
    filters.push({ fieldPath: 'teacherId', op: 'EQUAL', value: options.teacherId });
  }

  const result = await store.queryCollection<EducationalVideo>(VIDEOS_COLLECTION, filters);
  let videos = result
    .filter((row) => row.data && row.data.tenantId === tenantId)
    .map((row) => row.data);

  if (options?.publishedOnly) {
    videos = videos.filter((v) => v.status === 'published');
  }
  if (options?.stage && options.stage !== 'all') {
    videos = videos.filter((v) => v.stage === options.stage);
  }
  if (options?.grade && options.grade !== 'all') {
    videos = videos.filter((v) => v.grade === options.grade);
  }
  if (options?.subjectId && options.subjectId !== 'all') {
    videos = videos.filter((v) => v.subjectId === options.subjectId);
  }
  if (options?.groupId && options.groupId !== 'all') {
    videos = videos.filter((v) => v.assignedGroupIds?.includes(options.groupId!));
  }

  return videos.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Get single video by ID.
 */
export async function getVideoById(
  store: ILessonScoreStore,
  tenantId: string,
  videoId: string
): Promise<EducationalVideo | null> {
  const doc = await store.getDocument<EducationalVideo>(`${VIDEOS_COLLECTION}/${videoId}`);
  if (!doc.exists || !doc.data || doc.data.tenantId !== tenantId) {
    return null;
  }
  return doc.data;
}

/**
 * Create a new educational video lesson.
 */
export async function createEducationalVideo(
  store: ILessonScoreStore,
  tenantId: string,
  teacherId: string,
  teacherName: string,
  input: VideoCreateInput
): Promise<EducationalVideo> {
  const youtubeVideoId = extractYouTubeVideoId(input.sourceUrl);
  if (!youtubeVideoId) {
    throw new VideoServiceError(400, 'رابط الفيديو غير صالح. يرجى إدخال رابط يوتيوب معتمد');
  }

  if (!input.title || input.title.trim().length < 3) {
    throw new VideoServiceError(400, 'عنوان الفيديو يجب ألا يقل عن 3 أحرف');
  }

  const id = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();
  const status = input.status || 'published';
  const maxSessions =
    input.maxAuthorizedViews && input.maxAuthorizedViews > 0 ? input.maxAuthorizedViews : 5;

  const newVideo: EducationalVideo = {
    id,
    tenantId,
    teacherId,
    teacherName,
    title: input.title.trim(),
    description: input.description?.trim() || undefined,
    sourceType: 'youtube',
    sourceUrl: input.sourceUrl.trim(),
    youtubeVideoId,
    stage: input.stage,
    grade: input.grade,
    subjectId: input.subjectId,
    subjectName: input.subjectName,
    unitName: input.unitName?.trim() || undefined,
    lessonName: input.lessonName?.trim() || undefined,
    assignedGroupIds: input.assignedGroupIds || [],
    status,
    isPublished: status === 'published',
    isFreePreview: false,
    availableFrom: input.availableFrom,
    expirationDate: input.expirationDate,
    accessPolicy: input.accessPolicy || 'open_for_group',
    maxAuthorizedViews: maxSessions,
    maxAllowedSessions: maxSessions,
    thumbnailUrl: `https://img.youtube.com/vi/${youtubeVideoId}/hqdefault.jpg`,
    createdAt: now,
    updatedAt: now,
  };

  await store.commit([
    {
      type: 'set',
      documentPath: `${VIDEOS_COLLECTION}/${id}`,
      data: newVideo as unknown as Record<string, unknown>,
    },
  ]);

  return newVideo;
}

/**
 * Update an existing video lesson.
 */
export async function updateEducationalVideo(
  store: ILessonScoreStore,
  tenantId: string,
  videoId: string,
  teacherId: string,
  updates: Partial<VideoCreateInput>,
  canManageAll = false
): Promise<EducationalVideo> {
  const existing = await getVideoById(store, tenantId, videoId);
  if (!existing) {
    throw new VideoServiceError(404, 'الفيديو التعليمي غير موجود');
  }

  if (!canManageAll && existing.teacherId !== teacherId) {
    throw new VideoServiceError(403, 'غير مصرح لك بتعديل هذا الفيديو');
  }

  let youtubeVideoId = existing.youtubeVideoId;
  let sourceUrl = existing.sourceUrl;
  if (updates.sourceUrl && updates.sourceUrl !== existing.sourceUrl) {
    const extracted = extractYouTubeVideoId(updates.sourceUrl);
    if (!extracted) {
      throw new VideoServiceError(400, 'رابط الفيديو الجديد غير صالح');
    }
    youtubeVideoId = extracted;
    sourceUrl = updates.sourceUrl.trim();
  }

  const nextStatus = updates.status || existing.status;
  const nextMaxSessions =
    updates.maxAuthorizedViews || existing.maxAuthorizedViews || existing.maxAllowedSessions || 5;

  const updated: EducationalVideo = {
    ...existing,
    title: updates.title?.trim() || existing.title,
    description: updates.description !== undefined ? updates.description.trim() || undefined : existing.description,
    sourceUrl,
    youtubeVideoId,
    thumbnailUrl: `https://img.youtube.com/vi/${youtubeVideoId}/hqdefault.jpg`,
    stage: updates.stage || existing.stage,
    grade: updates.grade || existing.grade,
    subjectId: updates.subjectId || existing.subjectId,
    subjectName: updates.subjectName || existing.subjectName,
    unitName: updates.unitName !== undefined ? updates.unitName.trim() || undefined : existing.unitName,
    lessonName: updates.lessonName !== undefined ? updates.lessonName.trim() || undefined : existing.lessonName,
    assignedGroupIds: updates.assignedGroupIds || existing.assignedGroupIds,
    status: nextStatus,
    isPublished: nextStatus === 'published',
    availableFrom: updates.availableFrom,
    expirationDate: updates.expirationDate,
    accessPolicy: updates.accessPolicy || existing.accessPolicy,
    maxAuthorizedViews: nextMaxSessions,
    maxAllowedSessions: nextMaxSessions,
    updatedAt: new Date().toISOString(),
  };

  await store.commit([
    {
      type: 'set',
      documentPath: `${VIDEOS_COLLECTION}/${videoId}`,
      data: updated as unknown as Record<string, unknown>,
    },
  ]);

  return updated;
}

/**
 * Delete or archive an educational video.
 */
export async function deleteEducationalVideo(
  store: ILessonScoreStore,
  tenantId: string,
  videoId: string,
  teacherId: string,
  canManageAll = false
): Promise<void> {
  const existing = await getVideoById(store, tenantId, videoId);
  if (!existing) {
    throw new VideoServiceError(404, 'الفيديو التعليمي غير موجود');
  }

  if (!canManageAll && existing.teacherId !== teacherId) {
    throw new VideoServiceError(403, 'غير مصرح لك بحذف هذا الفيديو');
  }

  await store.commit([
    {
      type: 'delete',
      documentPath: `${VIDEOS_COLLECTION}/${videoId}`,
    },
  ]);
}

/**
 * Generate activation codes for a video lesson.
 */
export async function generateVideoActivationCodes(
  store: ILessonScoreStore,
  tenantId: string,
  teacherId: string,
  teacherName: string,
  videoId: string,
  videoTitle: string,
  count = 1,
  maxUses = 1,
  expiresAt?: string
): Promise<Array<{ id: string; rawCode: string; codePrefix: string; expiresAt?: string }>> {
  const generated: Array<{ id: string; rawCode: string; codePrefix: string; expiresAt?: string }> = [];
  const operations: FirestoreWriteOperation[] = [];
  const now = new Date().toISOString();

  for (let i = 0; i < count; i++) {
    const rawCode = generateSecureActivationCode();
    const codeHash = await hashActivationCode(rawCode);
    const codeId = `code_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`;
    const codePrefix = rawCode.slice(0, 8); // e.g., 'VID-K7X9'

    const record: VideoActivationCode = {
      id: codeId,
      tenantId,
      videoId,
      videoTitle,
      codePrefix,
      codeHash,
      teacherId,
      teacherName,
      maxUses,
      timesUsed: 0,
      status: 'active',
      expiresAt,
      createdAt: now,
    };

    operations.push({
      type: 'set',
      documentPath: `${CODES_COLLECTION}/${codeId}`,
      data: record as unknown as Record<string, unknown>,
    });

    generated.push({
      id: codeId,
      rawCode,
      codePrefix,
      expiresAt,
    });
  }

  await store.commit(operations);
  return generated;
}

/**
 * List activation codes for teacher management.
 */
export async function listVideoActivationCodes(
  store: ILessonScoreStore,
  tenantId: string,
  videoId?: string
): Promise<VideoActivationCode[]> {
  const filters: Array<{ fieldPath: string; op: 'EQUAL'; value: unknown }> = [
    { fieldPath: 'tenantId', op: 'EQUAL', value: tenantId },
  ];
  if (videoId) {
    filters.push({ fieldPath: 'videoId', op: 'EQUAL', value: videoId });
  }

  const result = await store.queryCollection<VideoActivationCode>(CODES_COLLECTION, filters);
  return result
    .filter((row) => row.data && row.data.tenantId === tenantId)
    .map((row) => row.data)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Revoke an active code.
 */
export async function revokeVideoActivationCode(
  store: ILessonScoreStore,
  tenantId: string,
  codeId: string
): Promise<void> {
  const doc = await store.getDocument<VideoActivationCode>(`${CODES_COLLECTION}/${codeId}`);
  if (!doc.exists || !doc.data || doc.data.tenantId !== tenantId) {
    throw new VideoServiceError(404, 'كود التفعيل غير موجود');
  }

  const updated: VideoActivationCode = {
    ...doc.data,
    status: 'revoked',
  };

  await store.commit([
    {
      type: 'set',
      documentPath: `${CODES_COLLECTION}/${codeId}`,
      data: updated as unknown as Record<string, unknown>,
    },
  ]);
}

/**
 * Transaction-safe redemption of activation code by a verified student.
 */
export async function redeemVideoActivationCode(
  store: ILessonScoreStore,
  tenantId: string,
  studentId: string,
  studentName: string,
  rawCode: string,
  canView?: (video: EducationalVideo) => boolean
): Promise<{ entitlement: VideoStudentEntitlement; video: EducationalVideo }> {
  const codeHash = await hashActivationCode(rawCode);

  const matched = await store.queryCollection<VideoActivationCode>(CODES_COLLECTION, [
    { fieldPath: 'tenantId', op: 'EQUAL', value: tenantId },
    { fieldPath: 'codeHash', op: 'EQUAL', value: codeHash },
  ]);

  if (!matched.length || !matched[0].data) {
    throw new VideoServiceError(400, 'كود التفعيل غير صحيح أو غير مخصص لهذا السنتر');
  }

  const codeRecord = matched[0].data;

  if (codeRecord.status === 'revoked') {
    throw new VideoServiceError(400, 'تم إلغاء صلاحية هذا الكود من قِبل إدارة السنتر');
  }

  if (codeRecord.status === 'redeemed' || codeRecord.timesUsed >= codeRecord.maxUses) {
    throw new VideoServiceError(400, 'تم استخدام هذا الكود بالكامل سابقاً');
  }

  if (codeRecord.expiresAt && new Date(codeRecord.expiresAt).getTime() < Date.now()) {
    throw new VideoServiceError(400, 'انتهت صلاحية هذا الكود');
  }

  const video = await getVideoById(store, tenantId, codeRecord.videoId);
  if (!video) {
    throw new VideoServiceError(404, 'الفيديو التعليمي المرتبط بهذا الكود لم يعد متاحاً');
  }

  if (video.status !== 'published' || (canView && !canView(video))) {
    throw new VideoServiceError(403, 'الفيديو غير متاح لهذا الطالب');
  }
  const entitlementId = `${studentId}_${video.id}`;
  const previous = await store.getDocument<VideoStudentEntitlement>(`${ENTITLEMENTS_COLLECTION}/${entitlementId}`);
  if (previous.exists && previous.data.codeId === codeRecord.id) {
    throw new VideoServiceError(400, 'فعّلت هذا الكود من قبل');
  }
  const now = new Date().toISOString();

  // Create or refresh entitlement
  const entitlement: VideoStudentEntitlement = {
    id: entitlementId,
    tenantId,
    studentId,
    studentName,
    videoId: video.id,
    videoTitle: video.title,
    codeId: codeRecord.id,
    grantedAt: now,
    expiresAt: codeRecord.expiresAt || video.expirationDate,
    maxSessions: video.maxAuthorizedViews || 5,
    consumedSessions: 0,
    isActive: true,
  };

  const updatedCode: VideoActivationCode = {
    ...codeRecord,
    timesUsed: codeRecord.timesUsed + 1,
    status: codeRecord.timesUsed + 1 >= codeRecord.maxUses ? 'redeemed' : 'active',
    redeemedByStudentId: studentId,
    redeemedByStudentName: studentName,
    redeemedAt: now,
  };

  await store.commit([
    {
      type: 'set',
      documentPath: `${CODES_COLLECTION}/${codeRecord.id}`,
      data: updatedCode as unknown as Record<string, unknown>,
    },
    {
      type: 'set',
      documentPath: `${ENTITLEMENTS_COLLECTION}/${entitlementId}`,
      data: entitlement as unknown as Record<string, unknown>,
    },
  ]);

  return { entitlement, video };
}

/**
 * Check if student has access to watch a video, and calculate remaining sessions.
 */
export async function checkStudentVideoAccess(
  store: ILessonScoreStore,
  tenantId: string,
  studentId: string,
  studentGroupIds: string[],
  video: EducationalVideo
): Promise<{
  hasAccess: boolean;
  reason?: string;
  remainingSessions: number;
  maxSessions: number;
  consumedSessions: number;
}> {
  // 1. Group membership check
  const isAssignedGroup =
    video.assignedGroupIds.length === 0 ||
    video.assignedGroupIds.some((gid) => studentGroupIds.includes(gid));

  if (!isAssignedGroup) {
    return {
      hasAccess: false,
      reason: 'الفيديو غير مخصص لمجموعتك الدراسية',
      remainingSessions: 0,
      maxSessions: video.maxAuthorizedViews,
      consumedSessions: 0,
    };
  }

  // 2. Open policy vs code requirement
  if (video.accessPolicy === 'open_for_group') {
    // Open for group: check sessions recorded
    const entitlementId = `${studentId}_${video.id}`;
    const entDoc = await store.getDocument<VideoStudentEntitlement>(
      `${ENTITLEMENTS_COLLECTION}/${entitlementId}`
    );
    const consumed = entDoc.exists && entDoc.data ? entDoc.data.consumedSessions : 0;
    const max = video.maxAuthorizedViews || 10;
    const remaining = Math.max(0, max - consumed);

    return {
      hasAccess: remaining > 0,
      reason: remaining > 0 ? undefined : 'استنفذت الحد الأقصى لجلسات المشاهدة المصرحة (تواصل مع مدرس المادة)',
      remainingSessions: remaining,
      maxSessions: max,
      consumedSessions: consumed,
    };
  }

  // 3. Requires code: must have active entitlement
  const entitlementId = `${studentId}_${video.id}`;
  const entDoc = await store.getDocument<VideoStudentEntitlement>(
    `${ENTITLEMENTS_COLLECTION}/${entitlementId}`
  );

  if (!entDoc.exists || !entDoc.data || !entDoc.data.isActive) {
    return {
      hasAccess: false,
      reason: 'يتطلب هذا الدرس كود تفعيل للمشاهدة. يرجى إدخال الكود الممنوح لك',
      remainingSessions: 0,
      maxSessions: video.maxAuthorizedViews,
      consumedSessions: 0,
    };
  }

  const ent = entDoc.data;
  const remaining = Math.max(0, ent.maxSessions - ent.consumedSessions);

  if (remaining <= 0) {
    return {
      hasAccess: false,
      reason: 'استنفذت جميع جلسات المشاهدة المتاحة لك على هذا الفيديو',
      remainingSessions: 0,
      maxSessions: ent.maxSessions,
      consumedSessions: ent.consumedSessions,
    };
  }

  return {
    hasAccess: true,
    remainingSessions: remaining,
    maxSessions: ent.maxSessions,
    consumedSessions: ent.consumedSessions,
  };
}

/**
 * Record and verify a playback session.
 * A session is counted only when verified playback passes the defined threshold (e.g. 60 seconds or 20% progress).
 */
export async function recordPlaybackProgress(
  store: ILessonScoreStore,
  tenantId: string,
  studentId: string,
  studentName: string,
  videoId: string,
  sessionToken: string,
  watchedSeconds: number,
  totalDurationSeconds: number
): Promise<{ counted: boolean; consumedSessions: number; remainingSessions: number }> {
  const video = await getVideoById(store, tenantId, videoId);
  if (!video) throw new VideoServiceError(404, 'الفيديو غير موجود');

  const sessionId = `sess_${sessionToken}_${studentId}`;
  const existingSession = await store.getDocument<VideoPlaybackSession>(
    `${SESSIONS_COLLECTION}/${sessionId}`
  );

  const completionPercentage =
    totalDurationSeconds > 0 ? Math.min(100, Math.round((watchedSeconds / totalDurationSeconds) * 100)) : 0;

  // Threshold: at least 45 seconds or 20% of duration
  const alreadyCounted = existingSession.exists && existingSession.data.isCountedSession;
  const shouldCount = !alreadyCounted && (watchedSeconds >= 45 || completionPercentage >= 20);

  const sessionRecord: VideoPlaybackSession = {
    id: sessionId,
    tenantId,
    videoId,
    studentId,
    studentName,
    startedAt: existingSession.exists && existingSession.data ? existingSession.data.startedAt : new Date().toISOString(),
    endedAt: new Date().toISOString(),
    watchedSeconds,
    totalDurationSeconds,
    completionPercentage,
    isCountedSession: existingSession.exists && existingSession.data?.isCountedSession ? true : shouldCount,
    sessionToken,
  };

  const ops: FirestoreWriteOperation[] = [
    {
      type: 'set',
      documentPath: `${SESSIONS_COLLECTION}/${sessionId}`,
      data: sessionRecord as unknown as Record<string, unknown>,
    },
  ];

  const entitlementId = `${studentId}_${videoId}`;
  const entDoc = await store.getDocument<VideoStudentEntitlement>(
    `${ENTITLEMENTS_COLLECTION}/${entitlementId}`
  );

  let consumed = 0;
  const entitlement = entDoc.exists ? entDoc.data : undefined;
  const max = entitlement?.maxSessions || video.maxAuthorizedViews || 5;
  if (video.accessPolicy === 'requires_code' && !video.isFreePreview && !entitlement?.isActive) {
    throw new VideoServiceError(403, 'يتطلب الفيديو كود تفعيل');
  }
  if (entitlement && (!entitlement.isActive || entitlement.tenantId !== tenantId ||
      (entitlement.expiresAt && Date.parse(entitlement.expiresAt) <= Date.now()))) {
    throw new VideoServiceError(403, 'انتهت صلاحية المشاهدة');
  }
  if (!alreadyCounted && (entitlement?.consumedSessions || 0) >= max) {
    throw new VideoServiceError(403, 'استنفدت جلسات المشاهدة المتاحة');
  }

  if (shouldCount) {
    if (entDoc.exists && entDoc.data) {
      consumed = entDoc.data.consumedSessions + 1;
      ops.push({
        type: 'set',
        documentPath: `${ENTITLEMENTS_COLLECTION}/${entitlementId}`,
        data: {
          ...entDoc.data,
          consumedSessions: consumed,
          lastSessionAt: new Date().toISOString(),
        } as unknown as Record<string, unknown>,
      });
    } else {
      consumed = 1;
      ops.push({
        type: 'set',
        documentPath: `${ENTITLEMENTS_COLLECTION}/${entitlementId}`,
        data: {
          id: entitlementId,
          tenantId,
          studentId,
          studentName,
          videoId,
          videoTitle: video.title,
          grantedAt: new Date().toISOString(),
          maxSessions: max,
          consumedSessions: 1,
          lastSessionAt: new Date().toISOString(),
          isActive: true,
        } as unknown as Record<string, unknown>,
      });
    }
  } else {
    consumed = entDoc.exists && entDoc.data ? entDoc.data.consumedSessions : 0;
  }

  await store.commit(ops);

  return {
    counted: shouldCount,
    consumedSessions: consumed,
    remainingSessions: Math.max(0, max - consumed),
  };
}

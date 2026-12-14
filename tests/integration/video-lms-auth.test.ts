import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import * as firebaseServer from '@/lib/firebase/server';
import {
  authorizeVideoUser,
  generateVideoActivationCodes, redeemVideoActivationCode, recordPlaybackProgress, checkStudentVideoAccess,
  createEducationalVideo,
  deleteEducationalVideo,
  resolveRequestAuthorization,
  updateEducationalVideo,
  VideoServiceError,
} from '@/lib/firebase/video-service';
import { getVideoAuthHeaders } from '@/lib/videos/client';
import type { ILessonScoreStore } from '@/lib/firebase/server';
import type { FirestoreWriteOperation } from '@/lib/firebase/firestore-rest';

class InMemoryVideoStore implements ILessonScoreStore {
  docs = new Map<string, Record<string, unknown>>();

  async getDocument<T = Record<string, unknown>>(
    documentPath: string
  ): Promise<{ exists: false } | { exists: true; data: T; updateTime?: string }> {
    const doc = this.docs.get(documentPath);
    if (!doc) return { exists: false };
    return { exists: true, data: JSON.parse(JSON.stringify(doc)) as T };
  }

  async queryCollection<T = Record<string, unknown>>(
    collectionId: string,
    filters: Array<{ fieldPath: string; op: string; value: unknown }>
  ): Promise<Array<{ data: T; updateTime?: string; id: string }>> {
    const out: Array<{ data: T; updateTime?: string; id: string }> = [];
    for (const [path, data] of this.docs.entries()) {
      if (!path.startsWith(`${collectionId}/`)) continue;
      if (filters.every((f) => data[f.fieldPath] === f.value)) {
        out.push({ id: path.slice(collectionId.length + 1), data: JSON.parse(JSON.stringify(data)) as T });
      }
    }
    return out;
  }

  async commit(writes: FirestoreWriteOperation[]): Promise<void> {
    for (const w of writes) {
      if (w.type === 'set') {
        this.docs.set(w.documentPath, JSON.parse(JSON.stringify(w.data)) as Record<string, unknown>);
      } else if (w.type === 'delete') {
        this.docs.delete(w.documentPath);
      }
    }
  }
}

describe('Educational Video LMS Authentication & Center/Teacher RBAC', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds Authorization header from preferred token for video API requests', async () => {
    const headers = await getVideoAuthHeaders('tok-video-123', true);
    expect(headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer tok-video-123',
    });
  });

  it('resolves Authorization from Bearer header or yc_token HttpOnly cookie fallback', () => {
    const reqWithHeader = new NextRequest('http://localhost/api/center/elmaher/videos', {
      headers: { authorization: 'Bearer header-tok' },
    });
    expect(resolveRequestAuthorization(reqWithHeader)).toBe('Bearer header-tok');

    const reqWithCookie = new NextRequest('http://localhost/api/center/elmaher/videos', {
      headers: { cookie: 'yc_token=cookie-tok; other=1' },
    });
    expect(resolveRequestAuthorization(reqWithCookie)).toBe('Bearer cookie-tok');

    const reqUnauth = new NextRequest('http://localhost/api/center/elmaher/videos');
    expect(resolveRequestAuthorization(reqUnauth)).toBeNull();
  });

  it('recognizes both CENTER_ADMIN and TEACHER memberships properly in authorizeVideoUser', async () => {
    const store = new InMemoryVideoStore();
    store.docs.set('staff_memberships/teacher-uid-1', {
      uid: 'teacher-uid-1',
      tenantId: 'tenant-elmaher-001',
      role: 'TEACHER',
      isActive: true,
    });
    store.docs.set('staff_memberships/admin-uid-1', {
      uid: 'admin-uid-1',
      tenantId: 'tenant-elmaher-001',
      role: 'CENTER_ADMIN',
      isActive: true,
    });

    vi.spyOn(firebaseServer, 'createServerFirestoreStore').mockResolvedValue(store);

    vi.spyOn(firebaseServer, 'verifyFirebaseIdToken').mockResolvedValueOnce({
      uid: 'teacher-uid-1',
      email: 't@teachers.yalla-center.invalid',
      emailVerified: true,
      rawClaims: {},
    });
    const teacherAuth = await authorizeVideoUser('Bearer t-tok', 'tenant-elmaher-001');
    expect(teacherAuth.role).toBe('TEACHER');
    expect(teacherAuth.isStaff).toBe(true);

    vi.spyOn(firebaseServer, 'verifyFirebaseIdToken').mockResolvedValueOnce({
      uid: 'admin-uid-1',
      email: 'admin_elmaher@elmaher.yallacenter.local',
      emailVerified: true,
      rawClaims: {},
    });
    const adminAuth = await authorizeVideoUser('Bearer a-tok', 'tenant-elmaher-001');
    expect(adminAuth.role).toBe('CENTER_ADMIN');
    expect(adminAuth.isStaff).toBe(true);

    await expect(authorizeVideoUser(null, 'tenant-elmaher-001')).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('persists code activation and counts a session once when a later heartbeat reaches the threshold', async () => {
    const store = new InMemoryVideoStore();
    const video = await createEducationalVideo(store, 'center-a', 'teacher', 'مدرس', {
      title: 'اختبار المشاهدة', sourceUrl: 'https://youtu.be/kT76C7UV1Bo',
      stage: 'secondary', grade: '3_sec', subjectId: 'math', subjectName: 'رياضيات',
      assignedGroupIds: ['g'], accessPolicy: 'requires_code', maxAuthorizedViews: 2,
    });
    const [code] = await generateVideoActivationCodes(store, 'center-a', 'teacher', 'مدرس', video.id, video.title, 1, 2);
    const redeem = () => redeemVideoActivationCode(store, 'center-a', 'student', 'طالب', code.rawCode);
    const report = (key: string, seconds: number) => recordPlaybackProgress(store, 'center-a', 'student', 'طالب', video.id, key, seconds, 600);
    await expect(report('start', 45)).rejects.toThrow(VideoServiceError);
    await redeem();
    expect((await report('one', 30)).counted).toBe(false);
    expect((await report('one', 45)).counted).toBe(true);
    expect((await report('one', 60)).consumedSessions).toBe(1);
    await expect(redeem()).rejects.toThrow(VideoServiceError);
    expect((await checkStudentVideoAccess(store, 'center-a', 'student', ['g'], video)).remainingSessions).toBe(1);
    expect((await report('two', 45)).remainingSessions).toBe(0);
    await expect(report('three', 45)).rejects.toThrow(VideoServiceError);
  });

  it('writes isPublished and maxAllowedSessions and allows CENTER_ADMIN to manage any center video', async () => {
    const store = new InMemoryVideoStore();
    const created = await createEducationalVideo(store, 'tenant-elmaher-001', 'teacher-uid-1', 'أ. أحمد', {
      title: 'تجربة فيديو تعليمي',
      sourceUrl: 'https://youtu.be/kT76C7UV1Bo?si=Gz4fI07CtKba9YJN',
      stage: 'secondary',
      grade: '3_sec',
      subjectId: 'sub-math-3sec',
      subjectName: 'الرياضيات',
      assignedGroupIds: [],
      accessPolicy: 'open_for_group',
      maxAuthorizedViews: 5,
    });

    expect(created.youtubeVideoId).toBe('kT76C7UV1Bo');
    expect(created.isPublished).toBe(true);
    expect(created.status).toBe('published');
    expect(created.maxAllowedSessions).toBe(5);
    expect(created.maxAuthorizedViews).toBe(5);

    // Another teacher cannot edit or delete
    await expect(
      updateEducationalVideo(store, 'tenant-elmaher-001', created.id, 'teacher-uid-2', { title: 'تعديل غير مصرح' }, false)
    ).rejects.toThrow(VideoServiceError);

    // Center Admin (canManageAll = true) can update & delete
    const updated = await updateEducationalVideo(
      store,
      'tenant-elmaher-001',
      created.id,
      'admin-uid-1',
      { title: 'تجربة محدثة', maxAuthorizedViews: 10 },
      true
    );
    expect(updated.title).toBe('تجربة محدثة');
    expect(updated.maxAllowedSessions).toBe(10);

    await deleteEducationalVideo(store, 'tenant-elmaher-001', created.id, 'admin-uid-1', true);
    expect(store.docs.has(`center_videos/${created.id}`)).toBe(false);
  });
});

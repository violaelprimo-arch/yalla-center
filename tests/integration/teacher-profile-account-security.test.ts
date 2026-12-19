import { describe, expect, it } from 'vitest';
import type { Tenant } from '@/lib/dal/types';
import { MockDataProvider } from '@/lib/dal/mock-data';
import {
  changeTeacherUsername,
  getSignedInTeacher,
  syncLinkedGoogleAccount,
  TeacherServiceError,
  updateTeacherAvatar,
  updateTeacherSelfProfile,
} from '@/lib/firebase/teacher-service';
import type { VerifiedFirebaseToken } from '@/lib/firebase/server';
import {
  detectAvatarImageFormat,
  extractR2KeyFromMediaUrl,
  isValidMediaObjectKey,
} from '@/lib/storage/r2-media';
import {
  extractFirebaseStorageObjectKey,
  uploadAvatarToFirebaseStorage,
} from '@/lib/storage/firebase-storage';
import { InMemoryTransactionalFirestoreStore } from '@/tests/helpers/in-memory-firestore';

const tenant: Tenant = {
  id: 'tenant-elmaher-001',
  slug: 'elmaher',
  nameAr: 'سنتر الماهر',
  nameEn: 'El Maher',
  phone: '01001234567',
  address: 'القاهرة',
  isActive: true,
  subscriptionPlan: 'pro',
  settings: { enableFCM: true, currency: 'EGP', enableWhatsApp: true },
  createdAt: '2026-11-23T00:18:46.196Z',
  updatedAt: '2026-11-29T09:24:16.167Z',
};

function seedTeacherWorld() {
  const store = new InMemoryTransactionalFirestoreStore();
  const dal = new MockDataProvider({ useOperationalFixtures: false, empty: true });
  const uid = 'uid-zizo-1';
  const teacherId = 'teacher-ahmed-1';

  store.seed(`master_stages/${tenant.id}~secondary`, {
    id: 'secondary',
    tenantId: tenant.id,
    nameAr: 'المرحلة الثانوية',
    order: 3,
    grades: [{ id: '3_sec', tenantId: tenant.id, stageId: 'secondary', nameAr: 'الثالث الثانوي', order: 3 }],
  });
  store.seed(`master_subjects/${tenant.id}~subj-math`, {
    id: 'subj-math',
    tenantId: tenant.id,
    nameAr: 'الرياضيات',
    stage: 'secondary',
    grade: '3_sec',
  });
  store.seed(`master_branches/${tenant.id}~branch-1`, {
    id: 'branch-1',
    tenantId: tenant.id,
    nameAr: 'بيجام',
    isActive: true,
  });

  const authEmail = 'zizo+elmaher@teachers.yalla-center.invalid';
  store.seed(`teacher_profiles/${tenant.id}~${teacherId}`, {
    id: teacherId,
    tenantId: tenant.id,
    fullName: 'أحمد عبد العزيز',
    phone: '01121320507',
    phone2: '',
    avatarData: null,
    avatarUrl: null,
    contracts: [{ model: 'private', value: 100, level: 'secondary' }],
    subjectIds: ['subj-math'],
    login: { mode: 'username', username: 'zizo' },
    authEmail,
    permissions: ['viewStudents', 'viewSchedule', 'viewAccount'],
    tabs: ['account', 'schedule', 'students', 'profile'],
    active: true,
    version: 1,
    updatedAt: '2026-11-26T06:20:16.499Z',
  });
  store.seed(`staff_memberships/${uid}`, {
    uid,
    tenantId: tenant.id,
    role: 'TEACHER',
    teacherId,
    email: authEmail,
    displayName: 'أحمد عبد العزيز',
    isActive: true,
  });
  store.seed(`users/${uid}`, {
    uid,
    tenantId: tenant.id,
    teacherId,
    username: 'zizo',
    fullName: 'أحمد عبد العزيز',
    role: 'TEACHER',
  });
  store.seed('system_usernames/zizo', {
    username: 'zizo',
    email: authEmail,
    uid,
    teacherId,
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
  });

  // Peer teacher claiming username "taken_prof"
  store.seed('system_usernames/taken_prof', {
    username: 'taken_prof',
    email: 'taken@teachers.yalla-center.invalid',
    uid: 'uid-peer-2',
    teacherId: 'teacher-peer-2',
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
  });

  const token: VerifiedFirebaseToken = {
    uid,
    email: authEmail,
    emailVerified: false,
    rawClaims: { firebase: { sign_in_provider: 'password' } },
  };

  return { store, dal, uid, teacherId, authEmail, token };
}

describe('Teacher Self-Profile, Avatar R2 Validation, Username Change & RBAC (Phases 2, 3, 4)', () => {
  it('updates allowed personal/professional profile fields while rejecting privilege & accounting overrides with 403', async () => {
    const { store, dal, token } = seedTeacherWorld();
    const ctx = { tenant, store, dal };
    const teacher = await getSignedInTeacher(ctx, token);

    const updated = await updateTeacherSelfProfile(
      ctx,
      teacher,
      token,
      {
        fullName: 'أ. أحمد عبد العزيز - ماث',
        phone: '01121320507',
        phone2: '01099887766',
        email: 'ahmed.math@gmail.com',
        bio: 'أستاذ الرياضيات للمرحلة الثانوية خبرة 12 عامًا',
        stages: ['secondary'],
        subjectIds: ['subj-math'],
        specialties: ['تفاضل وتكامل', 'جبر وهندسة فراغية'],
        version: 1,
      },
      { adminStore: store }
    );

    expect(updated.fullName).toBe('أ. أحمد عبد العزيز - ماث');
    expect(updated.bio).toContain('12 عامًا');
    expect(updated.specialties).toEqual(['تفاضل وتكامل', 'جبر وهندسة فراغية']);
    expect(updated.permissions).toEqual(['viewStudents', 'viewSchedule', 'viewAccount']);
    expect(updated.contracts).toEqual([{ model: 'private', value: 100, level: 'secondary' }]);
    expect(updated.version).toBe(2);

    // Must block privilege / contracts / groups mutation with 403
    for (const forbiddenBody of [
      { permissions: ['viewStudents', 'viewStudentDetails'] },
      { role: 'CENTER_ADMIN' },
      { contracts: [{ model: 'private', value: 100, level: 'secondary' }] },
      { groups: ['grp-hacked'] },
      { active: false },
    ]) {
      await expect(
        updateTeacherSelfProfile(ctx, updated, token, {
          fullName: 'أ. أحمد عبد العزيز',
          phone: '01121320507',
          ...forbiddenBody,
        })
      ).rejects.toMatchObject({ status: 403 });
    }
  });

  it('changes username atomically preserving exact UID, blocks taken usernames with 409, and keeps teacher login working', async () => {
    const { store, dal, token, uid, teacherId } = seedTeacherWorld();
    const ctx = { tenant, store, dal };
    const teacher = await getSignedInTeacher(ctx, token);

    await expect(
      changeTeacherUsername(ctx, teacher, token, { newUsername: 'taken_prof' }, { adminStore: store })
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      changeTeacherUsername(ctx, teacher, token, { newUsername: 'admin' }, { adminStore: store })
    ).rejects.toBeInstanceOf(TeacherServiceError);

    const res = await changeTeacherUsername(
      ctx,
      teacher,
      token,
      { newUsername: 'ahmed_math_26' },
      { adminStore: store }
    );
    expect(res.uid).toBe(uid);
    expect(res.username).toBe('ahmed_math_26');

    const oldMap = await store.getDocument('system_usernames/zizo');
    expect(oldMap.exists).toBe(false);

    const newMap = await store.getDocument<{ uid: string; email: string; teacherId: string }>('system_usernames/ahmed_math_26');
    expect(newMap.exists).toBe(true);
    if (newMap.exists) {
      expect(newMap.data.uid).toBe(uid);
      expect(newMap.data.teacherId).toBe(teacherId);
    }

    // Teacher STILL resolves cleanly via getSignedInTeacher using existing Firebase Auth token!
    const reResolved = await getSignedInTeacher(ctx, token);
    expect(reResolved.id).toBe(teacherId);
    expect(reResolved.login).toEqual({ mode: 'username', username: 'ahmed_math_26' });
  });

  it('syncs linked Google account while preserving UID and verifies R2 avatar binary & path security', async () => {
    const { store, dal, token, uid, teacherId } = seedTeacherWorld();
    const ctx = { tenant, store, dal };
    const teacher = await getSignedInTeacher(ctx, token);

    const googleToken: VerifiedFirebaseToken = {
      uid,
      email: 'ahmed.official@gmail.com',
      emailVerified: true,
      rawClaims: {
        firebase: {
          sign_in_provider: 'google.com',
          identities: { 'google.com': ['ahmed.official@gmail.com'] },
        },
      },
    };

    const linked = await syncLinkedGoogleAccount(ctx, teacher, googleToken, 'ahmed.official@gmail.com', {
      adminStore: store,
    });
    expect(linked.uid).toBe(uid);
    expect(linked.linkedGoogleEmail).toBe('ahmed.official@gmail.com');

    // Signing in via Google resolves same teacher cleanly
    const teacherViaGoogle = await getSignedInTeacher(ctx, googleToken);
    expect(teacherViaGoogle.id).toBe(teacherId);

    // Avatar URL update mirrors cleanly on teacher_profiles and users/{uid}
    const avatarRes = await updateTeacherAvatar(
      ctx,
      teacherViaGoogle,
      token,
      '/api/media/teachers/tenant-elmaher-001/teacher-ahmed-1/avatar-1.webp',
      { adminStore: store }
    );
    expect(avatarRes.profile.avatarUrl).toContain('/api/media/teachers/');
    const userDoc = await store.getDocument<{ avatarUrl: string; photoUrl: string }>(`users/${uid}`);
    expect(userDoc.exists && userDoc.data.avatarUrl).toBe(avatarRes.profile.avatarUrl);

    // Magic-byte verification & traversal protection for R2 uploads
    const validWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(detectAvatarImageFormat(validWebp, 'image/webp')?.ext).toBe('webp');
    const spoofedJpeg = new Uint8Array([0x3c, 0x73, 0x63, 0x72, 0x69, 0x70, 0x74, 0x3e, 0, 0, 0, 0]); // "<script>"
    expect(detectAvatarImageFormat(spoofedJpeg, 'image/jpeg')).toBeNull();
    expect(isValidMediaObjectKey('teachers/tenant-1/t-1/avatar.webp')).toBe(true);
    expect(isValidMediaObjectKey('teachers/../secrets.txt')).toBe(false);
    expect(extractR2KeyFromMediaUrl('/api/media/teachers/tenant-1/t-1/a.webp')).toBe('teachers/tenant-1/t-1/a.webp');

    // Firebase Storage URL parsing + upload URL construction
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          name: `teachers/${uid}/tenant-elmaher-001/${teacherId}/avatar-1.webp`,
          downloadTokens: 'tok-abc-123',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    try {
      const fbUrl = await uploadAvatarToFirebaseStorage({
        bucketName: 'yalla-center.firebasestorage.app',
        objectKey: `teachers/${uid}/tenant-elmaher-001/${teacherId}/avatar-1.webp`,
        bytes: validWebp,
        contentType: 'image/webp',
        idToken: 'fake-id-token',
      });
      expect(fbUrl).toContain('firebasestorage.googleapis.com/v0/b/yalla-center.firebasestorage.app/o/');
      expect(fbUrl).toContain('alt=media&token=tok-abc-123');
      expect(
        extractFirebaseStorageObjectKey(fbUrl, 'yalla-center.firebasestorage.app')
      ).toBe(`teachers/${uid}/tenant-elmaher-001/${teacherId}/avatar-1.webp`);
      expect(
        extractFirebaseStorageObjectKey(
          'https://firebasestorage.googleapis.com/v0/b/other-bucket/o/teachers%2F../secret',
          'yalla-center.firebasestorage.app'
        )
      ).toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

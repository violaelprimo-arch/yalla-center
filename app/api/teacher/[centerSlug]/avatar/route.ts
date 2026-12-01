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
  updateTeacherAvatar,
} from '@/lib/firebase/teacher-service';
import {
  AVATAR_MAX_RAW_BYTES,
  AVATAR_MAX_UPLOAD_BYTES,
  detectAvatarImageFormat,
  extractR2KeyFromMediaUrl,
  getR2MediaBucket,
} from '@/lib/storage/r2-media';
import {
  deleteAvatarFromFirebaseStorage,
  extractFirebaseStorageObjectKey,
  FirebaseStorageError,
  resolveFirebaseStorageBucket,
  uploadAvatarToFirebaseStorage,
} from '@/lib/storage/firebase-storage';

export const dynamic = 'force-dynamic';

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function handleError(err: unknown) {
  if (err instanceof FirebaseAuthError) return reply({ success: false, error: err.message }, err.status);
  if (err instanceof TeacherServiceError) return reply({ success: false, error: err.message }, err.status);
  if (err instanceof FirebaseStorageError) return reply({ success: false, error: err.message }, err.status);
  return reply({ success: false, error: 'تعذّر معالجة الصورة الشخصية' }, 500);
}

async function authorizeTeacher(req: NextRequest, centerSlug: string) {
  const idToken = extractBearerToken(req.headers.get('authorization'));
  if (!idToken) throw new FirebaseAuthError(401, 'سجّل الدخول بحساب Firebase للمتابعة');
  const token = await verifyFirebaseIdToken(idToken);
  const dal = getDataProvider(idToken);
  const tenant = await dal.getTenantBySlug(centerSlug);
  if (!tenant?.isActive) throw new TeacherServiceError(404, 'السنتر غير متاح');
  const store = await createServerFirestoreStore({ callerIdToken: idToken, requireServiceAccount: false });
  const context = { dal, tenant, store };
  const teacher = await getSignedInTeacher(context, token);
  return { idToken, token, context, teacher };
}

async function deletePreviousAvatarObject(params: {
  previousAvatarUrl: string | null;
  bucket: Awaited<ReturnType<typeof getR2MediaBucket>>;
  firebaseBucket: string | null;
  idToken: string;
}) {
  const { previousAvatarUrl, bucket, firebaseBucket, idToken } = params;
  if (!previousAvatarUrl) return;
  const oldR2Key = extractR2KeyFromMediaUrl(previousAvatarUrl);
  if (bucket && oldR2Key) {
    await bucket.delete(oldR2Key).catch(() => {});
  }
  const oldFirebaseKey = extractFirebaseStorageObjectKey(previousAvatarUrl, firebaseBucket);
  if (firebaseBucket && oldFirebaseKey) {
    await deleteAvatarFromFirebaseStorage({
      bucketName: firebaseBucket,
      objectKey: oldFirebaseKey,
      idToken,
    }).catch(() => {});
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ centerSlug: string }> | { centerSlug: string } }
) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { idToken, token, context, teacher } = await authorizeTeacher(req, centerSlug);

    const bucket = await getR2MediaBucket();
    const firebaseBucket = bucket ? null : await resolveFirebaseStorageBucket();
    if (!bucket && !firebaseBucket) {
      return reply(
        {
          success: false,
          error: 'خدمة التخزين السحابي غير مفعّلة أو غير مضبوطة (Firebase Storage / R2).',
        },
        503
      );
    }

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof Blob)) {
      throw new TeacherServiceError(400, 'يرجى اختيار ملف صورة صالح');
    }

    if (file.size === 0) {
      throw new TeacherServiceError(400, 'ملف الصورة فارغ');
    }
    if (file.size > AVATAR_MAX_RAW_BYTES) {
      throw new TeacherServiceError(413, 'حجم الصورة يتجاوز الحد الأقصى المسموح (10 ميجابايت)');
    }
    if (file.size > AVATAR_MAX_UPLOAD_BYTES) {
      throw new TeacherServiceError(413, 'حجم الصورة بعد القص يجب ألا يتجاوز 4 ميجابايت');
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const declaredMime = file.type ? file.type.toLowerCase().trim() : undefined;
    const format = detectAvatarImageFormat(bytes, declaredMime);
    if (!format) {
      throw new TeacherServiceError(400, 'صيغة الصورة غير مدعومة. الصيغ المسموحة هي JPEG وPNG وWebP فقط.');
    }

    const fileSuffix = `avatar-${Date.now()}-${crypto.randomUUID()}.${format.ext}`;
    let objectKey: string;
    let avatarUrl: string;

    if (bucket) {
      objectKey = `teachers/${context.tenant.id}/${teacher.id}/${fileSuffix}`;
      await bucket.put(objectKey, bytes, {
        httpMetadata: {
          contentType: format.mimeType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
      });
      avatarUrl = `/api/media/${objectKey}`;
    } else {
      objectKey = `teachers/${token.uid}/${context.tenant.id}/${teacher.id}/${fileSuffix}`;
      avatarUrl = await uploadAvatarToFirebaseStorage({
        bucketName: firebaseBucket!,
        objectKey,
        bytes,
        contentType: format.mimeType,
        idToken,
      });
    }

    try {
      const { profile, previousAvatarUrl } = await updateTeacherAvatar(context, teacher, token, avatarUrl);
      if (previousAvatarUrl !== avatarUrl) {
        await deletePreviousAvatarObject({
          previousAvatarUrl,
          bucket,
          firebaseBucket,
          idToken,
        });
      }
      return reply({
        success: true,
        avatarUrl,
        version: profile.version,
        updatedAt: profile.updatedAt,
      });
    } catch (dbErr) {
      // Rollback uploaded object if Firestore metadata save fails so no orphan files accumulate
      if (bucket) {
        await bucket.delete(objectKey).catch(() => {});
      } else if (firebaseBucket) {
        await deleteAvatarFromFirebaseStorage({
          bucketName: firebaseBucket,
          objectKey,
          idToken,
        }).catch(() => {});
      }
      throw dbErr;
    }
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ centerSlug: string }> | { centerSlug: string } }
) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { idToken, token, context, teacher } = await authorizeTeacher(req, centerSlug);
    const bucket = await getR2MediaBucket();
    const firebaseBucket = await resolveFirebaseStorageBucket();
    const { profile, previousAvatarUrl } = await updateTeacherAvatar(context, teacher, token, null);
    await deletePreviousAvatarObject({
      previousAvatarUrl,
      bucket,
      firebaseBucket,
      idToken,
    });
    return reply({
      success: true,
      avatarUrl: null,
      version: profile.version,
      updatedAt: profile.updatedAt,
    });
  } catch (err) {
    return handleError(err);
  }
}

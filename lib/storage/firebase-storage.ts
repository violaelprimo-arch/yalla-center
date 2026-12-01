export class FirebaseStorageError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'FirebaseStorageError';
    this.status = status;
  }
}

export async function resolveFirebaseStorageBucket(): Promise<string | null> {
  const fromProcess = (
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    process.env.FIREBASE_STORAGE_BUCKET ||
    ''
  ).trim();
  if (fromProcess) return fromProcess;

  try {
    const { getCloudflareContext } = await import('@opennextjs/cloudflare');
    const ctx = await getCloudflareContext({ async: true });
    const env = ctx?.env as unknown as Record<string, unknown> | undefined;
    const raw =
      (typeof env?.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET === 'string'
        ? env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
        : '') ||
      (typeof env?.FIREBASE_STORAGE_BUCKET === 'string' ? env.FIREBASE_STORAGE_BUCKET : '');
    const trimmed = raw.trim();
    return trimmed || null;
  } catch {
    return null;
  }
}

export async function uploadAvatarToFirebaseStorage(params: {
  bucketName: string;
  objectKey: string;
  bytes: Uint8Array;
  contentType: string;
  idToken: string;
}): Promise<string> {
  const { bucketName, objectKey, bytes, contentType, idToken } = params;
  const endpoint = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucketName)}/o?uploadType=media&name=${encodeURIComponent(objectKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Firebase ${idToken}`,
      'Content-Type': contentType,
    },
    body: Buffer.from(bytes),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    name?: string;
    downloadTokens?: string;
    error?: { code?: number; message?: string };
  };

  if (!res.ok) {
    if (res.status === 404) {
      throw new FirebaseStorageError(
        503,
        'تخزين Firebase Storage غير مهيأ بعد على المشروع (تحقق من تفعيل Storage في Firebase Console).'
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw new FirebaseStorageError(
        403,
        'صلاحيات Firebase Storage تمنع الرفع حاليًا. يرجى نشر storage.rules على المشروع.'
      );
    }
    throw new FirebaseStorageError(
      502,
      payload.error?.message || `تعذّر رفع الصورة إلى Firebase Storage (${res.status})`
    );
  }

  const savedName = typeof payload.name === 'string' && payload.name ? payload.name : objectKey;
  const firstToken =
    typeof payload.downloadTokens === 'string'
      ? payload.downloadTokens
          .split(',')
          .map((item) => item.trim())
          .find(Boolean) || ''
      : '';

  return `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucketName)}/o/${encodeURIComponent(savedName)}?alt=media${
    firstToken ? `&token=${encodeURIComponent(firstToken)}` : ''
  }`;
}

export async function deleteAvatarFromFirebaseStorage(params: {
  bucketName: string;
  objectKey: string;
  idToken: string;
}): Promise<void> {
  const { bucketName, objectKey, idToken } = params;
  const endpoint = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucketName)}/o/${encodeURIComponent(objectKey)}`;

  const res = await fetch(endpoint, {
    method: 'DELETE',
    headers: {
      Authorization: `Firebase ${idToken}`,
    },
  });

  if (!res.ok && res.status !== 404) {
    throw new FirebaseStorageError(res.status, 'تعذّر حذف الصورة السابقة من Firebase Storage');
  }
}

export function extractFirebaseStorageObjectKey(
  url: string | null | undefined,
  expectedBucket?: string | null
): string | null {
  if (!url || typeof url !== 'string') return null;
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'firebasestorage.googleapis.com') return null;
    const match = parsed.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    if (!match) return null;
    const bucket = decodeURIComponent(match[1]);
    if (expectedBucket && bucket !== expectedBucket) return null;
    const objectKey = decodeURIComponent(match[2]);
    if (!objectKey || objectKey.includes('..') || !objectKey.startsWith('teachers/')) {
      return null;
    }
    return objectKey;
  } catch {
    return null;
  }
}

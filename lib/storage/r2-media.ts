export interface R2ObjectPutOptions {
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
}

export interface R2ObjectBodyLike {
  body: ReadableStream<Uint8Array> | null;
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
  size?: number;
  etag?: string;
}

export interface R2BucketLike {
  put(key: string, value: ArrayBuffer | ArrayBufferView | ReadableStream, options?: R2ObjectPutOptions): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete(keys: string | string[]): Promise<void>;
}

export const AVATAR_MAX_RAW_BYTES = 10 * 1024 * 1024; // 10 MB before processing
export const AVATAR_MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB after client resize/crop

export async function getR2MediaBucket(): Promise<R2BucketLike | null> {
  try {
    const { getCloudflareContext } = await import('@opennextjs/cloudflare');
    const ctx = await getCloudflareContext({ async: true });
    const env = ctx?.env as unknown as Record<string, unknown> | undefined;
    const bucket = env?.R2_MEDIA as R2BucketLike | undefined;
    if (bucket && typeof bucket.put === 'function' && typeof bucket.get === 'function') {
      return bucket;
    }
    return null;
  } catch {
    return null;
  }
}

export function detectAvatarImageFormat(
  bytes: Uint8Array,
  declaredMime?: string
): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' } | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (isJpeg) {
    if (declaredMime && declaredMime !== 'image/jpeg' && declaredMime !== 'image/jpg') return null;
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  if (isPng) {
    if (declaredMime && declaredMime !== 'image/png') return null;
    return { mimeType: 'image/png', ext: 'png' };
  }

  // WebP: RIFF....WEBP
  const isWebp =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  if (isWebp) {
    if (declaredMime && declaredMime !== 'image/webp') return null;
    return { mimeType: 'image/webp', ext: 'webp' };
  }

  return null;
}

export function extractR2KeyFromMediaUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const prefix = '/api/media/';
  if (!url.startsWith(prefix)) return null;
  const raw = url.slice(prefix.length).split('?')[0];
  if (!raw || raw.includes('..') || raw.startsWith('/')) return null;
  return raw;
}

export function isValidMediaObjectKey(key: string): boolean {
  if (!key || key.length > 300) return false;
  const segments = key.split('/');
  if (segments.length < 3 || segments[0] !== 'teachers') return false;
  return segments.every((seg) => /^[a-zA-Z0-9._-]+$/.test(seg) && seg !== '.' && seg !== '..');
}

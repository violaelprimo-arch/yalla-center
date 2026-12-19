import { NextRequest, NextResponse } from 'next/server';
import { getR2MediaBucket, isValidMediaObjectKey } from '@/lib/storage/r2-media';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ key: string[] }> | { key: string[] } }
) {
  const { key: keySegments } = await Promise.resolve(context.params);
  const objectKey = Array.isArray(keySegments) ? keySegments.map(decodeURIComponent).join('/') : '';

  if (!isValidMediaObjectKey(objectKey)) {
    return NextResponse.json({ error: 'مسار الملف غير صالح' }, { status: 400 });
  }

  const bucket = await getR2MediaBucket();
  if (!bucket) {
    return NextResponse.json(
      { error: 'تخزين الملفات السحابي R2 غير مفعّل في هذه البيئة' },
      { status: 503 }
    );
  }

  const obj = await bucket.get(objectKey);
  if (!obj || !obj.body) {
    return NextResponse.json({ error: 'الصورة غير موجودة' }, { status: 404 });
  }

  return new NextResponse(obj.body, {
    status: 200,
    headers: {
      'Content-Type': obj.httpMetadata?.contentType || 'image/webp',
      'Cache-Control': obj.httpMetadata?.cacheControl || 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

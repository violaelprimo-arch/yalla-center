import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  authorizeStaffMember,
  CenterOperationsError,
} from '@/lib/firebase/center-operations-service';
import {
  exportTenantBundle,
  saveTenantBackupSnapshot,
} from '@/lib/firebase/backup-service';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  verifyFirebaseIdToken,
} from '@/lib/firebase/server';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ centerSlug: string }> | { centerSlug: string } }
) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const bearer = extractBearerToken(req.headers.get('authorization'));
    if (!bearer) throw new CenterOperationsError(401, 'يرجى تسجيل الدخول للمتابعة.');

    const dal = getDataProvider(bearer);
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) throw new CenterOperationsError(404, 'السنتر غير موجود أو غير نشط.');

    const { uid } = await verifyFirebaseIdToken(bearer);
    const store = await createServerFirestoreStore({ callerIdToken: bearer });
    await authorizeStaffMember(store, uid, tenant.id, ['CENTER_ADMIN', 'PLATFORM_OWNER']);

    const bundle = await exportTenantBundle(store, {
      id: tenant.id,
      slug: tenant.slug,
      nameAr: tenant.nameAr,
    });

    const download = req.nextUrl.searchParams.get('download') === '1';
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    if (download) {
      const dateStr = new Date().toISOString().slice(0, 10);
      headers['Content-Disposition'] = `attachment; filename="yalla-center-${tenant.slug}-backup-${dateStr}.json"`;
    }

    return NextResponse.json(bundle, { status: 200, headers });
  } catch (err) {
    if (err instanceof CenterOperationsError || err instanceof FirebaseAuthError) {
      return NextResponse.json({ message: err.message }, { status: err.status });
    }
    return NextResponse.json({ message: 'تعذّر تصدير بيانات السنتر.' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ centerSlug: string }> | { centerSlug: string } }
) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const bearer = extractBearerToken(req.headers.get('authorization'));
    if (!bearer) throw new CenterOperationsError(401, 'يرجى تسجيل الدخول للمتابعة.');

    const dal = getDataProvider(bearer);
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) throw new CenterOperationsError(404, 'السنتر غير موجود أو غير نشط.');

    const { uid } = await verifyFirebaseIdToken(bearer);
    const store = await createServerFirestoreStore({ callerIdToken: bearer });
    await authorizeStaffMember(store, uid, tenant.id, ['CENTER_ADMIN', 'PLATFORM_OWNER']);

    const snapshot = await saveTenantBackupSnapshot({
      store,
      tenant: { id: tenant.id, slug: tenant.slug, nameAr: tenant.nameAr },
      actorUid: uid,
      trigger: 'manual',
    });

    return NextResponse.json(
      { ok: true, ...snapshot, message: 'تم حفظ نسخة احتياطية سحابية كاملة للسنتر بنجاح.' },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof CenterOperationsError || err instanceof FirebaseAuthError) {
      return NextResponse.json({ message: err.message }, { status: err.status });
    }
    return NextResponse.json({ message: 'تعذّر إنشاء النسخة الاحتياطية.' }, { status: 500 });
  }
}

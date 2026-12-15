import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  hasPlatformOwnerClaim,
  verifyFirebaseIdToken,
  type StaffMembershipRecord,
} from '@/lib/firebase/server';

export const dynamic = 'force-dynamic';

/**
 * Synchronizes a cryptographically verified Firebase ID token into the HttpOnly
 * `yc_token` session cookie so long-lived client persistence never falls out of
 * sync with server middleware after 1-hour Firebase JWT rotations or sleep/idle.
 */
export async function POST(request: NextRequest) {
  try {
    let bodyToken = '';
    try {
      const body = (await request.json()) as { idToken?: string };
      bodyToken = typeof body?.idToken === 'string' ? body.idToken.trim() : '';
    } catch {
      bodyToken = '';
    }

    const idToken = extractBearerToken(request.headers.get('authorization')) || bodyToken;
    if (!idToken) {
      return NextResponse.json(
        { authenticated: false, error: 'يلزم إرسال رمز جلسة Firebase صالح' },
        { status: 401 }
      );
    }

    const verified = await verifyFirebaseIdToken(idToken);
    const store = await createServerFirestoreStore({ callerIdToken: idToken });
    const membershipDoc = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${verified.uid}`);
    const membership = membershipDoc.exists ? membershipDoc.data : null;

    const isOwner =
      hasPlatformOwnerClaim(verified.rawClaims) ||
      (membership?.isActive && membership.role === 'PLATFORM_OWNER');

    if (!isOwner && (!membership || !membership.isActive)) {
      return NextResponse.json(
        { authenticated: false, error: 'هذا الحساب غير مفعّل أو تم إيقاف صلاحياته' },
        { status: 403 }
      );
    }

    let tenantSlug = '';
    if (membership?.tenantId) {
      const dal = getDataProvider(idToken);
      const tenant = await dal.getTenantById(membership.tenantId).catch(() => null);
      if (tenant && !tenant.isActive && !isOwner) {
        return NextResponse.json(
          { authenticated: false, error: 'تم إيقاف حساب السنتر التابع له هذا المستخدم' },
          { status: 403 }
        );
      }
      tenantSlug = tenant?.slug ?? '';
    }

    const isProd = process.env.NODE_ENV === 'production';
    const cookieMaxAge = 86400 * 30;
    const secureAttr = isProd ? '; Secure' : '';

    const resolvedRole = isOwner ? 'PLATFORM_OWNER' : membership?.role ?? 'TEACHER';
    const requires2fa = ['PLATFORM_OWNER', 'CENTER_ADMIN', 'ACCOUNTANT'].includes(resolvedRole);

    const response = NextResponse.json({
      authenticated: true,
      uid: verified.uid,
      role: resolvedRole,
      tenantId: membership?.tenantId ?? null,
      tenantSlug,
      requires2fa,
      expiresAt: typeof verified.rawClaims?.exp === 'number' ? verified.rawClaims.exp : Math.floor(Date.now() / 1000) + 3600,
    });

    response.headers.append(
      'Set-Cookie',
      `yc_token=${idToken}; Path=/; Max-Age=${cookieMaxAge}; HttpOnly; SameSite=Lax${secureAttr}`
    );
    if (requires2fa) {
      response.headers.append(
        'Set-Cookie',
        `yc_2fa_required=1; Path=/; Max-Age=${cookieMaxAge}; HttpOnly; SameSite=Lax${secureAttr}`
      );
    } else {
      response.headers.append('Set-Cookie', 'yc_2fa_required=; Path=/; Max-Age=0; SameSite=Lax');
    }
    response.headers.append('Set-Cookie', 'yc_role=; Path=/; Max-Age=0; SameSite=Lax');
    response.headers.append('Set-Cookie', 'yc_tenant=; Path=/; Max-Age=0; SameSite=Lax');
    response.headers.append('Set-Cookie', 'yc_user_id=; Path=/; Max-Age=0; SameSite=Lax');
    return response;
  } catch (err) {
    if (err instanceof FirebaseAuthError) {
      return NextResponse.json({ authenticated: false, error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json(
      { authenticated: false, error: 'تعذّر تحديث جلسة المصادقة' },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from 'next/server';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  hasPlatformOwnerClaim,
  verifyFirebaseIdToken,
  type StaffMembershipRecord,
} from '@/lib/firebase/server';
import { isTotpRequiredForRole } from '@/lib/auth/totp';
import { verifyTotpVerifiedCookie } from '@/lib/auth/totp-cookie';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const token =
      extractBearerToken(req.headers.get('authorization')) ||
      req.cookies.get('yc_token')?.value ||
      '';
    if (!token) {
      return NextResponse.json({ message: 'يرجى تسجيل الدخول.' }, { status: 401 });
    }

    const verified = await verifyFirebaseIdToken(token);
    const store = await createServerFirestoreStore({ callerIdToken: token });

    let role = hasPlatformOwnerClaim(verified.rawClaims) ? 'PLATFORM_OWNER' : '';
    if (!role) {
      const m = await store
        .getDocument<StaffMembershipRecord>(`staff_memberships/${verified.uid}`)
        .catch(() => null);
      role = m?.exists && m.data?.isActive ? m.data.role : '';
    }

    const required = isTotpRequiredForRole(role);
    const twoFaDoc = await store
      .getDocument<{ enrolled?: boolean }>(`user_2fa/${verified.uid}`)
      .catch(() => null);
    const enrolled = Boolean(twoFaDoc?.exists && twoFaDoc.data?.enrolled);
    const verifiedSession = await verifyTotpVerifiedCookie(
      req.cookies.get('yc_2fa')?.value,
      verified.uid
    );

    return NextResponse.json(
      { required, enrolled, verified: verifiedSession, role },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    const status = err instanceof FirebaseAuthError ? err.status : 500;
    return NextResponse.json({ message: 'تعذّر فحص حالة 2FA.' }, { status });
  }
}

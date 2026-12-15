import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  verifyFirebaseIdToken,
} from '@/lib/firebase/server';
import { buildOtpAuthUri, generateTotpSecret } from '@/lib/auth/totp';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const token =
      extractBearerToken(req.headers.get('authorization')) ||
      req.cookies.get('yc_token')?.value ||
      '';
    if (!token) {
      return NextResponse.json({ message: 'يرجى تسجيل الدخول أولاً.' }, { status: 401 });
    }

    const verified = await verifyFirebaseIdToken(token);
    const store = await createServerFirestoreStore({ callerIdToken: token });

    const secret = generateTotpSecret();
    const otpauthUri = buildOtpAuthUri({
      secret,
      accountName: verified.email || verified.uid,
      issuer: 'Yalla Center',
    });
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, { width: 220, margin: 1 });

    await store.commit([
      {
        type: 'set',
        documentPath: `user_2fa/${verified.uid}`,
        data: {
          uid: verified.uid,
          secret,
          enrolled: false,
          updatedAt: new Date().toISOString(),
        },
      },
    ]);

    return NextResponse.json(
      { secret, otpauthUri, qrDataUrl },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    const status = err instanceof FirebaseAuthError ? err.status : 500;
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'تعذّر تهيئة التحقق بخطوتين.' },
      { status }
    );
  }
}

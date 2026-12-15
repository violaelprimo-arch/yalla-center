import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  verifyFirebaseIdToken,
} from '@/lib/firebase/server';
import { verifyTotpCode } from '@/lib/auth/totp';
import { signTotpVerifiedCookie } from '@/lib/auth/totp-cookie';

export const dynamic = 'force-dynamic';

const schema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'أدخل رمز التحقق المكون من 6 أرقام.'),
});

export async function POST(req: NextRequest) {
  try {
    const token =
      extractBearerToken(req.headers.get('authorization')) ||
      req.cookies.get('yc_token')?.value ||
      '';
    if (!token) {
      return NextResponse.json({ message: 'يرجى تسجيل الدخول أولاً.' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { message: parsed.error.issues[0]?.message || 'رمز التحقق غير صالح.' },
        { status: 400 }
      );
    }

    const verified = await verifyFirebaseIdToken(token);
    const store = await createServerFirestoreStore({ callerIdToken: token });

    const snap = await store.getDocument<{ secret?: string; enrolled?: boolean }>(
      `user_2fa/${verified.uid}`
    );
    if (!snap.exists || !snap.data?.secret) {
      return NextResponse.json(
        { message: 'لم يتم تهيئة التحقق بخطوتين لهذا الحساب بعد.' },
        { status: 400 }
      );
    }

    if (!verifyTotpCode(snap.data.secret, parsed.data.code, 1)) {
      return NextResponse.json({ message: 'رمز التحقق غير صحيح أو منتهي الصلاحية.' }, { status: 401 });
    }

    if (!snap.data.enrolled) {
      await store.commit([
        {
          type: 'set',
          documentPath: `user_2fa/${verified.uid}`,
          data: {
            uid: verified.uid,
            secret: snap.data.secret,
            enrolled: true,
            enrolledAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
      ]);
    }

    const cookieVal = await signTotpVerifiedCookie(verified.uid);
    const isProd = process.env.NODE_ENV === 'production';
    const res = NextResponse.json(
      { ok: true, verified: true, message: 'تم التحقق بنجاح.' },
      { headers: { 'Cache-Control': 'no-store' } }
    );
    res.cookies.set('yc_2fa', cookieVal, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/',
      maxAge: 43200,
    });
    res.cookies.set('yc_2fa_required', '', { path: '/', maxAge: 0 });
    return res;
  } catch (err) {
    const status = err instanceof FirebaseAuthError ? err.status : 500;
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'تعذّر التحقق من الرمز.' },
      { status }
    );
  }
}

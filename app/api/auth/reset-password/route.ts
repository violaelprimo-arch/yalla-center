import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_FIREBASE_WEB_CONFIG } from '@/lib/firebase/client';
import { getDataProvider } from '@/lib/dal/factory';
import {
  lookupSystemUsernameRecord,
  resolveUsernameCandidateEmails,
} from '@/lib/auth/username-resolution';

export const dynamic = 'force-dynamic';

function reply(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return reply({ error: 'بيانات الطلب غير صالحة' }, 400);
    }

    const { identifier } = body as { identifier?: string };
    if (!identifier || typeof identifier !== 'string') {
      return reply({ error: 'يرجى إدخال اسم المستخدم أو البريد الإلكتروني' }, 400);
    }

    const trimmedIdentifier = identifier.trim().toLowerCase();
    if (!trimmedIdentifier) {
      return reply({ error: 'يرجى إدخال اسم المستخدم أو البريد الإلكتروني' }, 400);
    }

    const dal = getDataProvider();
    const allTenants = await dal.getTenants().catch(() => []);
    const resolved = await resolveUsernameCandidateEmails({
      identifier: trimmedIdentifier,
      tenants: allTenants,
      lookupSystemUsername: lookupSystemUsernameRecord,
    });
    const targetEmail = resolved.candidates[0] || `${trimmedIdentifier}@auth.yallacenter.com`;

    const apiKey =
      process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ||
      process.env.FIREBASE_API_KEY?.trim() ||
      DEFAULT_FIREBASE_WEB_CONFIG.apiKey;

    const resetUrl = `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${apiKey}`;
    const response = await fetch(resetUrl, {
      signal: AbortSignal.timeout(12000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestType: 'PASSWORD_RESET',
        email: targetEmail,
      }),
    });

    if (response.status >= 500 || response.status === 429) {
      return reply({ error: 'خدمة الاستعادة غير متاحة مؤقتًا.' }, 503);
    }

    // Always return safe ambiguous message to prevent account enumeration
    return reply({
      success: true,
      message: 'إذا كان هذا الحساب مسجلاً في المنصة، فستصلك رسالة إعادة ضبط كلمة المرور على البريد الإلكتروني المسجل.',
    });
  } catch {
    return reply({ error: 'تعذّر الاتصال بخدمة استعادة كلمة المرور.' }, 503);
  }
}

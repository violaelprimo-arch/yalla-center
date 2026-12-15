import { NextRequest, NextResponse } from 'next/server';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  hasPlatformOwnerClaim,
  verifyFirebaseIdToken,
  type StaffMembershipRecord,
} from '@/lib/firebase/server';
import { COMMUNICATION_SETTINGS_PATH } from '@/lib/saas/public-server';
import { INITIAL_COMMUNICATION_SETTINGS } from '@/lib/saas/service';
import type { PlatformCommunicationSettings } from '@/lib/saas/types';

export const dynamic = 'force-dynamic';

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function verifyOwner(req: NextRequest) {
  const bearer = extractBearerToken(req.headers.get('authorization'));
  if (!bearer) {
    throw new FirebaseAuthError(401, 'يرجى تسجيل الدخول بحساب مالك المنصة للمتابعة.');
  }

  const { uid, rawClaims } = await verifyFirebaseIdToken(bearer);
  const store = await createServerFirestoreStore({ callerIdToken: bearer });

  let isOwner = hasPlatformOwnerClaim(rawClaims);
  if (!isOwner) {
    try {
      const membership = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${uid}`);
      if (membership.exists && membership.data?.isActive && membership.data.role === 'PLATFORM_OWNER') {
        isOwner = true;
      }
    } catch {
      isOwner = false;
    }
  }

  if (!isOwner) {
    throw new FirebaseAuthError(403, 'هذه العملية تتطلب صلاحية مالك المنصة.');
  }

  return { store };
}

export async function GET(req: NextRequest) {
  try {
    const { store } = await verifyOwner(req);
    const snap = await store
      .getDocument<PlatformCommunicationSettings>(COMMUNICATION_SETTINGS_PATH)
      .catch(() => null);
    return reply({
      settings:
        snap?.exists && snap.data
          ? { ...INITIAL_COMMUNICATION_SETTINGS, ...snap.data }
          : INITIAL_COMMUNICATION_SETTINGS,
    });
  } catch (err) {
    const status = err instanceof FirebaseAuthError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'تعذّر تحميل إعدادات التواصل.';
    return reply({ message }, status);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { store } = await verifyOwner(req);
    const body = (await req.json().catch(() => null)) as {
      settings?: Partial<PlatformCommunicationSettings>;
    } | null;

    if (!body?.settings) {
      return reply({ message: 'بيانات الإعدادات غير صالحة.' }, 400);
    }

    const nextSettings: PlatformCommunicationSettings = {
      ...INITIAL_COMMUNICATION_SETTINGS,
      ...body.settings,
    };

    await store.commit([
      {
        type: 'set',
        documentPath: COMMUNICATION_SETTINGS_PATH,
        data: nextSettings as unknown as Record<string, unknown>,
      },
    ]);
    return reply({ ok: true, settings: nextSettings });
  } catch (err) {
    const status = err instanceof FirebaseAuthError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'تعذّر حفظ إعدادات التواصل.';
    return reply({ message }, status);
  }
}

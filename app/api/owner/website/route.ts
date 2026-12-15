import { NextRequest, NextResponse } from 'next/server';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  hasPlatformOwnerClaim,
  verifyFirebaseIdToken,
  type StaffMembershipRecord,
} from '@/lib/firebase/server';
import {
  WEBSITE_DRAFT_PATH,
  WEBSITE_PUBLISHED_PATH,
} from '@/lib/saas/public-server';
import { INITIAL_WEBSITE_CONFIG } from '@/lib/saas/service';
import type { WebsiteConfig } from '@/lib/saas/types';

export const dynamic = 'force-dynamic';

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function verifyOwner(req: NextRequest) {
  const bearer = extractBearerToken(req.headers.get('authorization'));
  if (!bearer) {
    throw new FirebaseAuthError(401, 'يرجى تسجيل الدخول بحساب مالك المنصة للمتابعة.');
  }

  const { uid, email, rawClaims } = await verifyFirebaseIdToken(bearer);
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

  return { uid, email, store };
}

export async function GET(req: NextRequest) {
  try {
    const { store } = await verifyOwner(req);
    const [draftSnap, pubSnap] = await Promise.all([
      store.getDocument<WebsiteConfig>(WEBSITE_DRAFT_PATH).catch(() => null),
      store.getDocument<WebsiteConfig>(WEBSITE_PUBLISHED_PATH).catch(() => null),
    ]);

    return reply({
      draft: draftSnap?.exists && draftSnap.data ? draftSnap.data : INITIAL_WEBSITE_CONFIG,
      published: pubSnap?.exists && pubSnap.data ? pubSnap.data : INITIAL_WEBSITE_CONFIG,
    });
  } catch (err) {
    const status = err instanceof FirebaseAuthError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'تعذّر تحميل بيانات CMS الموقع.';
    return reply({ message }, status);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { email, store } = await verifyOwner(req);
    const body = (await req.json().catch(() => null)) as {
      action?: 'save_draft' | 'publish';
      config?: WebsiteConfig;
    } | null;

    if (!body?.config) {
      return reply({ message: 'بيانات الموقع غير صالحة.' }, 400);
    }

    const now = new Date().toISOString();
    const nextDraft: WebsiteConfig = {
      ...INITIAL_WEBSITE_CONFIG,
      ...body.config,
      version: (body.config.version || 0) + 1,
    };

    await store.commit([
      {
        type: 'set',
        documentPath: WEBSITE_DRAFT_PATH,
        data: nextDraft as unknown as Record<string, unknown>,
      },
    ]);

    if (body.action === 'publish') {
      const nextPublished: WebsiteConfig = {
        ...nextDraft,
        lastPublishedAt: now,
        publishedBy: email || 'platform-owner',
      };
      await store.commit([
        {
          type: 'set',
          documentPath: WEBSITE_PUBLISHED_PATH,
          data: nextPublished as unknown as Record<string, unknown>,
        },
      ]);
      return reply({ ok: true, draft: nextDraft, published: nextPublished });
    }

    return reply({ ok: true, draft: nextDraft });
  } catch (err) {
    const status = err instanceof FirebaseAuthError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'تعذّر حفظ بيانات الموقع.';
    return reply({ message }, status);
  }
}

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
import { listAuditLogs, recordAuditLog } from '@/lib/firebase/audit-service';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: { centerSlug: string } | Promise<{ centerSlug: string }>;
};

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function authorizeAuditViewer(req: NextRequest, centerSlug: string) {
  const bearer =
    extractBearerToken(req.headers.get('authorization')) ||
    req.cookies.get('yc_token')?.value?.trim() ||
    null;
  if (!bearer) {
    throw new FirebaseAuthError(401, 'سجّل الدخول للمتابعة');
  }

  const verified = await verifyFirebaseIdToken(bearer);
  const dal = getDataProvider(bearer);
  const tenant = await dal.getTenantBySlug(centerSlug);
  if (!tenant?.isActive) {
    throw new FirebaseAuthError(401, 'السنتر غير متاح أو غير نشط');
  }

  const store = await createServerFirestoreStore({ callerIdToken: bearer });
  const isOwner = hasPlatformOwnerClaim(verified.rawClaims);
  let role = isOwner ? 'PLATFORM_OWNER' : '';
  let displayName = verified.name || verified.email || '';

  if (!isOwner) {
    const membership = await store
      .getDocument<StaffMembershipRecord>(`staff_memberships/${verified.uid}`)
      .catch(() => ({ exists: false as const }));
    if (membership.exists && membership.data?.isActive) {
      if (membership.data.role === 'PLATFORM_OWNER') {
        role = 'PLATFORM_OWNER';
      } else if (membership.data.tenantId === tenant.id && membership.data.role === 'CENTER_ADMIN') {
        role = 'CENTER_ADMIN';
      }
      displayName = membership.data.displayName || displayName;
    }
  }

  if (!role) {
    throw new FirebaseAuthError(403, 'سجل النشاط متاح لمدير السنتر ومالك المنصة فقط');
  }

  return { tenant, store, uid: verified.uid, role, displayName };
}

export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { tenant, store } = await authorizeAuditViewer(req, centerSlug);
    const { searchParams } = new URL(req.url);

    const logs = await listAuditLogs(store, tenant.id, {
      fromDate: searchParams.get('fromDate') || undefined,
      toDate: searchParams.get('toDate') || undefined,
      actor: searchParams.get('actor') || undefined,
      action: searchParams.get('action') || undefined,
    });

    return reply({ success: true, data: logs });
  } catch (error) {
    if (error instanceof FirebaseAuthError) {
      return reply({ success: false, error: error.message }, error.status);
    }
    const message = error instanceof Error ? error.message : 'تعذّر تحميل سجل النشاط';
    return reply({ success: false, error: message }, 500);
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { tenant, store, uid, role, displayName } = await authorizeAuditViewer(req, centerSlug);
    const body = (await req.json().catch(() => null)) as {
      action?: string;
      targetType?: string;
      targetId?: string;
      before?: Record<string, unknown> | null;
      after?: Record<string, unknown> | null;
    } | null;

    if (!body?.action || !body?.targetType || !body?.targetId) {
      return reply({ success: false, error: 'بيانات سجل النشاط غير مكتملة' }, 400);
    }

    const entry = await recordAuditLog(store, {
      tenantId: tenant.id,
      actorUid: uid,
      actorRole: role,
      actorName: displayName,
      action: body.action,
      targetType: body.targetType,
      targetId: body.targetId,
      before: body.before ?? null,
      after: body.after ?? null,
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return reply({ success: true, data: entry });
  } catch (error) {
    if (error instanceof FirebaseAuthError) {
      return reply({ success: false, error: error.message }, error.status);
    }
    const message = error instanceof Error ? error.message : 'تعذّر تسجيل النشاط';
    return reply({ success: false, error: message }, 500);
  }
}

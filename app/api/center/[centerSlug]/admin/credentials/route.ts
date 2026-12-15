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
import {
  createOrUpdateCenterAdminCredentials,
  validateAdminUsername,
} from '@/lib/firebase/center-admin-service';
import { recordAuditLog } from '@/lib/firebase/audit-service';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: { centerSlug: string } | Promise<{ centerSlug: string }>;
};

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function authorizeCenterAdmin(req: NextRequest, centerSlug: string) {
  const bearer = extractBearerToken(req.headers.get('authorization'));
  if (!bearer) {
    throw new FirebaseAuthError(401, 'سجّل الدخول بحساب السنتر للمتابعة');
  }

  const dal = getDataProvider(bearer);
  const tenant = await dal.getTenantBySlug(centerSlug);
  if (!tenant?.isActive) {
    throw new FirebaseAuthError(401, 'السنتر غير متاح أو غير نشط');
  }

  const { uid, email, rawClaims } = await verifyFirebaseIdToken(bearer);
  const store = await createServerFirestoreStore({ callerIdToken: bearer });

  const isOwner = hasPlatformOwnerClaim(rawClaims);
  let isCenterAdmin = isOwner;

  if (!isCenterAdmin) {
    try {
      const membership = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${uid}`);
      if (
        membership.exists &&
        membership.data?.isActive &&
        membership.data.tenantId === tenant.id &&
        membership.data.role === 'CENTER_ADMIN'
      ) {
        isCenterAdmin = true;
      }
    } catch {
      isCenterAdmin = false;
    }
  }

  if (!isCenterAdmin) {
    throw new FirebaseAuthError(403, 'هذه العملية تتطلب صلاحية مدير السنتر الرئيسي (Center Admin)');
  }

  return { uid, email, tenant, store, bearer };
}

// GET /api/center/[centerSlug]/admin/credentials — Retrieve current admin username metadata
export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { tenant, store } = await authorizeCenterAdmin(req, centerSlug);

    const tenantDoc = await store.getDocument<Record<string, unknown>>(`tenants/${tenant.id}`);
    const adminUsername =
      (tenantDoc.exists && typeof tenantDoc.data.adminUsername === 'string' && tenantDoc.data.adminUsername) ||
      `admin_${tenant.slug}`;

    return reply({
      success: true,
      username: adminUsername,
      email: (tenantDoc.exists && (tenantDoc.data.adminEmail as string)) || '',
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
    });
  } catch (error) {
    if (error instanceof FirebaseAuthError) {
      return reply({ success: false, error: error.message }, error.status);
    }
    const message = error instanceof Error ? error.message : 'تعذّر جلب بيانات الحساب الإداري';
    return reply({ success: false, error: message }, 500);
  }
}

// POST /api/center/[centerSlug]/admin/credentials — Self-service update for Center Admin credentials
export async function POST(req: NextRequest, { params }: RouteContext) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { tenant, store, bearer, uid } = await authorizeCenterAdmin(req, centerSlug);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return reply({ success: false, error: 'بيانات الطلب غير صالحة' }, 400);
    }

    const tenantDoc = await store.getDocument<Record<string, unknown>>(`tenants/${tenant.id}`);
    const currentUsername =
      (tenantDoc.exists && typeof tenantDoc.data.adminUsername === 'string' && tenantDoc.data.adminUsername) ||
      `admin_${tenant.slug}`;

    const newUsername =
      typeof body.username === 'string' && body.username.trim()
        ? validateAdminUsername(body.username)
        : currentUsername;

    const newPassword =
      typeof body.password === 'string' && body.password.trim() ? body.password.trim() : undefined;

    if (newPassword && newPassword.length < 8) {
      return reply({ success: false, error: 'كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف' }, 400);
    }

    const result = await createOrUpdateCenterAdminCredentials(
      store,
      {
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
        adminUsername: newUsername,
        adminPassword: newPassword,
        adminEmail:
          (tenantDoc.exists && (tenantDoc.data.adminEmail as string)) ||
          `admin_${newUsername}@${tenant.slug}.yallacenter.local`,
        adminName: (tenantDoc.exists && (tenantDoc.data.adminName as string)) || tenant.nameAr,
        previousUsername: currentUsername,
      },
      bearer
    );

    await recordAuditLog(store, {
      tenantId: tenant.id,
      actorUid: uid,
      actorRole: 'CENTER_ADMIN',
      action: 'CREDENTIALS_UPDATE',
      targetType: 'credentials',
      targetId: result.uid,
      before: { username: currentUsername },
      after: { username: result.username, passwordChanged: Boolean(newPassword) },
      userAgent: req.headers.get('user-agent') || 'unknown',
    }).catch(() => {});

    return reply({
      success: true,
      message: 'تم تحديث بيانات تسجيل الدخول لمدير السنتر بنجاح',
      username: result.username,
      email: result.email,
    });
  } catch (error) {
    if (error instanceof FirebaseAuthError) {
      return reply({ success: false, error: error.message }, error.status);
    }
    const message = error instanceof Error ? error.message : 'تعذّر تحديث بيانات تسجيل الدخول';
    return reply({ success: false, error: message }, 500);
  }
}

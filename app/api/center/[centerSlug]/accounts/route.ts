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
  AccountProvisioningError,
  listCenterAccounts,
  provisionCenterAccount,
  updateCenterAccount,
} from '@/lib/firebase/account-provisioning-service';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: { centerSlug: string } | Promise<{ centerSlug: string }>;
};

function reply(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

async function authorizeAccountsManager(req: NextRequest, centerSlug: string) {
  const bearer =
    extractBearerToken(req.headers.get('authorization')) ||
    req.cookies.get('yc_token')?.value?.trim() ||
    null;

  if (!bearer) {
    throw new FirebaseAuthError(401, 'سجّل الدخول بحساب مدير السنتر للمتابعة');
  }

  const dal = getDataProvider(bearer);
  const tenant = await dal.getTenantBySlug(centerSlug);
  if (!tenant || !tenant.isActive) {
    throw new FirebaseAuthError(403, 'السنتر غير متاح أو غير نشط');
  }

  const { uid, rawClaims } = await verifyFirebaseIdToken(bearer);
  const store = await createServerFirestoreStore({ callerIdToken: bearer });

  let authorized = hasPlatformOwnerClaim(rawClaims);
  if (!authorized) {
    try {
      const membership = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${uid}`);
      if (
        membership.exists &&
        membership.data?.isActive &&
        (membership.data.role === 'PLATFORM_OWNER' ||
          (membership.data.tenantId === tenant.id && membership.data.role === 'CENTER_ADMIN'))
      ) {
        authorized = true;
      }
    } catch {
      authorized = false;
    }
  }

  if (!authorized) {
    throw new FirebaseAuthError(403, 'هذه العملية تتطلب صلاحية مدير السنتر أو مالك المنصة');
  }

  return { uid, tenant, store, bearer };
}

export async function GET(req: NextRequest, { params }: RouteContext) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { tenant, store } = await authorizeAccountsManager(req, centerSlug);
    const accounts = await listCenterAccounts(store, tenant.id);
    return reply({
      success: true,
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      accounts,
    });
  } catch (error) {
    if (error instanceof FirebaseAuthError || error instanceof AccountProvisioningError) {
      return reply({ success: false, error: error.message }, error.status);
    }
    const message = error instanceof Error ? error.message : 'تعذّر جلب قائمة الحسابات';
    return reply({ success: false, error: message }, 500);
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { tenant, store, bearer } = await authorizeAccountsManager(req, centerSlug);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return reply({ success: false, error: 'بيانات الطلب غير صالحة' }, 400);
    }

    const account = await provisionCenterAccount(
      store,
      {
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
        role: String(body.role || ''),
        fullName: String(body.fullName || ''),
        username: String(body.username || ''),
        password: typeof body.password === 'string' ? body.password : undefined,
        email: typeof body.email === 'string' ? body.email : undefined,
        phone: typeof body.phone === 'string' ? body.phone : undefined,
        branchIds: Array.isArray(body.branchIds) ? body.branchIds : undefined,
        teacherId: typeof body.teacherId === 'string' ? body.teacherId : undefined,
        studentId: typeof body.studentId === 'string' ? body.studentId : undefined,
        studentCode: typeof body.studentCode === 'string' ? body.studentCode : undefined,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
      },
      bearer
    );

    return reply({
      success: true,
      account,
      message: 'تم إنشاء حساب البوابة وتفعيل الصلاحيات بنجاح',
    }, 201);
  } catch (error) {
    if (error instanceof FirebaseAuthError || error instanceof AccountProvisioningError) {
      return reply({ success: false, error: error.message }, error.status);
    }
    const message = error instanceof Error ? error.message : 'تعذّر إنشاء الحساب';
    return reply({ success: false, error: message }, 500);
  }
}

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { tenant, store, bearer } = await authorizeAccountsManager(req, centerSlug);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return reply({ success: false, error: 'بيانات الطلب غير صالحة' }, 400);
    }

    const account = await updateCenterAccount(
      store,
      {
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
        uid: String(body.uid || ''),
        role: typeof body.role === 'string' ? body.role : undefined,
        fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
        username: typeof body.username === 'string' ? body.username : undefined,
        password: typeof body.password === 'string' ? body.password : undefined,
        phone: typeof body.phone === 'string' ? body.phone : undefined,
        branchIds: Array.isArray(body.branchIds) ? body.branchIds : undefined,
        studentId: typeof body.studentId === 'string' ? body.studentId : undefined,
        studentCode: typeof body.studentCode === 'string' ? body.studentCode : undefined,
        isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
      },
      bearer
    );

    return reply({
      success: true,
      account,
      message: 'تم تحديث بيانات وحالة الحساب بنجاح',
    });
  } catch (error) {
    if (error instanceof FirebaseAuthError || error instanceof AccountProvisioningError) {
      return reply({ success: false, error: error.message }, error.status);
    }
    const message = error instanceof Error ? error.message : 'تعذّر تحديث الحساب';
    return reply({ success: false, error: message }, 500);
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDataProvider } from '@/lib/dal/factory';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  getFirebaseApiKey,
  getFirebaseProjectId,
  getServiceAccountAccessToken,
  hasPlatformOwnerClaim,
  verifyFirebaseIdToken,
  type StaffMembershipRecord,
} from '@/lib/firebase/server';

export const dynamic = 'force-dynamic';
type Params = { params: { centerSlug: string } | Promise<{ centerSlug: string }> };

const ACCOUNT_ROLES = ['BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST', 'STUDENT', 'PARENT'] as const;

const createAccountSchema = z.object({
  role: z.enum(ACCOUNT_ROLES),
  fullName: z.string().trim().min(2, 'الاسم الكامل مطلوب').max(120),
  username: z.string().trim().min(2, 'اسم المستخدم مطلوب').max(48).regex(/^[a-zA-Z0-9._-]+$/, 'اسم المستخدم يقبل أحرف إنجليزية وأرقام و . _ - فقط'),
  password: z.string().min(6, 'كلمة المرور يجب ألا تقل عن 6 أحرف').max(128),
  studentId: z.string().trim().max(120).optional(),
  studentCode: z.string().trim().max(64).optional(),
  guardianPhone: z.string().trim().max(32).optional(),
  phone: z.string().trim().max(32).optional(),
});

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function syntheticEmail(slug: string, role: string, username: string) {
  const safeSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || 'center';
  const safeUser = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const roleTag = role.toLowerCase().replace(/_/g, '');
  return `${safeUser}.${roleTag}@${safeSlug}.accounts.yallacenter.internal`;
}

async function authorizeManager(req: NextRequest, centerSlug: string) {
  const bearer = extractBearerToken(req.headers.get('authorization'));
  if (!bearer) throw new FirebaseAuthError(401, 'سجّل الدخول بحساب مدير السنتر للمتابعة');
  const verified = await verifyFirebaseIdToken(bearer);
  const dal = getDataProvider(bearer);
  const tenant = await dal.getTenantBySlug(centerSlug);
  if (!tenant?.isActive) throw new FirebaseAuthError(401, 'السنتر غير متاح أو غير نشط');
  const store = await createServerFirestoreStore({ callerIdToken: bearer, requireServiceAccount: false });

  const isOwner = hasPlatformOwnerClaim(verified.rawClaims);
  let allowed = isOwner;
  if (!allowed) {
    const m = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${verified.uid}`).catch(() => ({ exists: false as const, data: undefined }));
    if (m.exists && m.data?.isActive && m.data.tenantId === tenant.id && m.data.role === 'CENTER_ADMIN') {
      allowed = true;
    }
  }
  if (!allowed) {
    throw new FirebaseAuthError(403, 'صلاحية مدير السنتر أو مالك المنصة مطلوبة لإدارة الحسابات');
  }
  return { tenant, store, verified };
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 28);
}

async function provisionOrUpdateAuthUser(uid: string, email: string, password: string): Promise<string> {
  const token = await getServiceAccountAccessToken(fetch, 'https://www.googleapis.com/auth/identitytoolkit').catch(() => null);
  if (token) {
    const base = `https://identitytoolkit.googleapis.com/v1/projects/${getFirebaseProjectId()}/accounts`;
    const post = (suffix: string, body: object) =>
      fetch(base + suffix, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    const created = await post('', { localId: uid, email, password });
    const createData = (await created.json().catch(() => ({}))) as { localId?: string; error?: { message?: string } };
    if (created.ok && createData.localId) return createData.localId;

    if (['EMAIL_EXISTS', 'LOCAL_ID_EXISTS', 'DUPLICATE_LOCAL_ID', 'DUPLICATE_EMAIL'].includes(createData.error?.message ?? '')) {
      const lookup = await post(':lookup', { email: [email] });
      const lookupData = (await lookup.json().catch(() => ({}))) as { users?: Array<{ localId: string }> };
      const existingUid = lookupData.users?.[0]?.localId || uid;
      const updated = await post(':update', { localId: existingUid, email, password });
      if (!updated.ok) {
        throw new Error('تعذّر تحديث كلمة المرور في Firebase Authentication');
      }
      return existingUid;
    }

    throw new Error(createData.error?.message || 'تعذّر إنشاء الحساب في Firebase Authentication');
  }

  // Fallback client Identity Toolkit signUp
  const apiKey = getFirebaseApiKey();
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const data = (await res.json().catch(() => ({}))) as { localId?: string; error?: { message?: string } };
  if (res.ok && data.localId) return data.localId;
  if (data.error?.message === 'EMAIL_EXISTS') {
    const signInRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const signInData = (await signInRes.json().catch(() => ({}))) as { localId?: string };
    if (signInRes.ok && signInData.localId) return signInData.localId;
  }
  throw new Error('تعذّر تهيئة الحساب السحابي. تأكد من إعدادات حساب خدمة Firebase');
}

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { tenant, store } = await authorizeManager(req, centerSlug);
    const rows = await store.queryCollection<Record<string, unknown>>('system_usernames', [
      { fieldPath: 'tenantId', op: 'EQUAL', value: tenant.id },
    ]);
    const accounts = rows.map((r) => ({
      username: r.data.username || r.id,
      role: r.data.role || 'STAFF',
      displayName: r.data.displayName || r.data.username || '',
      email: r.data.email || '',
      studentCode: r.data.studentCode || null,
      guardianPhone: r.data.guardianPhone || null,
      updatedAt: r.data.updatedAt || r.data.createdAt || null,
    }));
    return reply({ success: true, accounts });
  } catch (err) {
    if (err instanceof FirebaseAuthError) return reply({ success: false, error: err.message }, err.status);
    return reply({ success: false, error: 'تعذّر جلب قائمة الحسابات' }, 500);
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const { tenant, store } = await authorizeManager(req, centerSlug);
    const raw = await req.json().catch(() => null);
    const parsed = createAccountSchema.safeParse(raw);
    if (!parsed.success) {
      return reply({ success: false, error: parsed.error.issues[0]?.message || 'بيانات غير صالحة' }, 400);
    }

    const input = parsed.data;
    const normalizedUsername = input.username.trim().toLowerCase();
    const existing = await store
      .getDocument<{ tenantId?: string; uid?: string; email?: string }>(`system_usernames/${normalizedUsername}`)
      .catch(() => ({ exists: false as const, data: undefined }));

    if (existing.exists && existing.data?.tenantId && existing.data.tenantId !== tenant.id) {
      return reply({ success: false, error: 'اسم المستخدم مستخدم بالفعل في سنتر آخر. اختر اسماً مختلفاً.' }, 409);
    }

    const email = (existing.exists && existing.data?.email) || syntheticEmail(tenant.slug, input.role, normalizedUsername);
    const defaultUid =
      (existing.exists && existing.data?.uid) ||
      `yc_acc_${await digest(`${tenant.id}:${input.role}:${normalizedUsername}`)}`;

    const uid = await provisionOrUpdateAuthUser(defaultUid, email, input.password);
    const now = new Date().toISOString();

    await store.commit([
      {
        type: 'set',
        documentPath: `system_usernames/${normalizedUsername}`,
        data: {
          username: normalizedUsername,
          email,
          uid,
          role: input.role,
          displayName: input.fullName,
          tenantId: tenant.id,
          tenantSlug: tenant.slug,
          studentId: input.studentId || null,
          studentCode: input.studentCode || null,
          guardianPhone: input.guardianPhone || null,
          phone: input.phone || input.guardianPhone || null,
          updatedAt: now,
        },
      },
      {
        type: 'set',
        documentPath: `staff_memberships/${uid}`,
        data: {
          uid,
          email,
          displayName: input.fullName,
          tenantId: tenant.id,
          role: input.role,
          studentId: input.studentId || null,
          studentCode: input.studentCode || null,
          guardianPhone: input.guardianPhone || null,
          isActive: true,
        },
      },
    ]);

    return reply({
      success: true,
      account: {
        uid,
        username: normalizedUsername,
        role: input.role,
        displayName: input.fullName,
        email,
        studentCode: input.studentCode || null,
      },
    });
  } catch (err) {
    if (err instanceof FirebaseAuthError) return reply({ success: false, error: err.message }, err.status);
    const msg = err instanceof Error ? err.message : 'تعذّر حفظ الحساب';
    return reply({ success: false, error: msg }, 500);
  }
}

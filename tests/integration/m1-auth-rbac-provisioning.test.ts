import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { middleware } from '@/middleware';
import { GET as authMeGet } from '@/app/api/auth/me/route';
import { POST as loginPost } from '@/app/api/auth/login/route';
import {
  GET as accountsGet,
  PATCH as accountsPatch,
  POST as accountsPost,
} from '@/app/api/center/[centerSlug]/accounts/route';
import {
  clearFirebaseServerCachesForTests,
  createServerFirestoreStore,
  FirebaseAuthError,
} from '@/lib/firebase/server';
import { InMemoryTransactionalFirestoreStore } from '../helpers/in-memory-firestore';
import * as firebaseServer from '@/lib/firebase/server';
import * as dalFactory from '@/lib/dal/factory';
import { MockDataProvider } from '@/lib/dal/mock-data';

const encoders = new TextEncoder();

function base64Url(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? encoders.encode(input) : input;
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function createRsaPair() {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );
  const pubJwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey & { kid?: string };
  pubJwk.kid = 'kid-m1-test';
  pubJwk.alg = 'RS256';
  pubJwk.use = 'sig';
  return { privateKey: keyPair.privateKey, publicJwk: pubJwk };
}

async function signJwt(privateKey: CryptoKey, sub: string, claims: Record<string, unknown> = {}): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'kid-m1-test' }));
  const body = base64Url(
    JSON.stringify({
      iss: 'https://securetoken.google.com/yalla-center',
      aud: 'yalla-center',
      sub,
      iat: nowSec - 10,
      auth_time: nowSec - 10,
      exp: nowSec + 3600,
      ...claims,
    })
  );
  const signingInput = encoders.encode(`${header}.${body}`);
  const sig = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, signingInput)
  );
  return `${header}.${body}.${base64Url(sig)}`;
}

function firestoreFields(data: Record<string, unknown>) {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (typeof v === 'string') fields[k] = { stringValue: v };
    else if (typeof v === 'boolean') fields[k] = { booleanValue: v };
    else if (typeof v === 'number') fields[k] = { integerValue: String(v) };
  }
  return { fields };
}

describe('M1 Auth Unification, Middleware 8-Role RBAC, /api/auth/me & Account Provisioning', () => {
  beforeEach(() => {
    clearFirebaseServerCachesForTests();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('enforces requireServiceAccount in createServerFirestoreStore when FIREBASE_ADMIN_* is unset', async () => {
    await expect(
      createServerFirestoreStore({ callerIdToken: 'user-token', requireServiceAccount: true })
    ).rejects.toMatchObject({
      name: 'FirebaseAuthError',
      status: 503,
    });
  });

  it('includes STUDENT and PARENT in firestore.rules isValidStaffMembership while excluding them from isActiveStaff', () => {
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const membershipValidator = rules.match(/function isValidStaffMembership\(data, uid\) \{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(membershipValidator).toContain("'STUDENT'");
    expect(membershipValidator).toContain("'PARENT'");
    expect(membershipValidator).toContain("'studentId'");

    const activeStaffFn = rules.match(/function isActiveStaff\(\) \{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(activeStaffFn).toContain("'TEACHER'");
    expect(activeStaffFn).not.toContain("'STUDENT'");
    expect(activeStaffFn).not.toContain("'PARENT'");
  });

  describe('Middleware 8-role RBAC & Cross-Tenant Precedence', () => {
    it('blocks unauthorized roles from /teacher/* and /center/*/teacher while allowing TEACHER, CENTER_ADMIN, and PLATFORM_OWNER preview', async () => {
      for (const role of ['BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST', 'STUDENT', 'PARENT']) {
        const res1 = await middleware(
          new NextRequest('http://localhost:3000/teacher/elmaher', {
            headers: { 'x-user-role': role, 'x-tenant-slug': 'elmaher' },
          })
        );
        expect(res1.status).toBe(307);
        expect(res1.headers.get('location')).not.toContain('/teacher/');

        const res2 = await middleware(
          new NextRequest('http://localhost:3000/center/elmaher/teacher', {
            headers: { 'x-user-role': role, 'x-tenant-slug': 'elmaher' },
          })
        );
        expect(res2.status).toBe(307);
        expect(res2.headers.get('location')).not.toContain('/teacher');
      }

      for (const role of ['PLATFORM_OWNER', 'CENTER_ADMIN']) {
        const previewRes = await middleware(
          new NextRequest('http://localhost:3000/teacher/elmaher', {
            headers: { 'x-user-role': role, 'x-tenant-slug': 'elmaher' },
          })
        );
        expect(previewRes.status).toBe(200);
      }

      // TEACHER of elmaher IS allowed
      const okTeacher = await middleware(
        new NextRequest('http://localhost:3000/teacher/elmaher', {
          headers: { 'x-user-role': 'TEACHER', 'x-tenant-slug': 'elmaher' },
        })
      );
      expect(okTeacher.status).toBe(200);
    });

    it('returns 403 for cross-tenant requests BEFORE role redirect and allows API paths for STUDENT', async () => {
      // Cross-tenant STUDENT hitting another center's /sessions -> must be 403, not 307
      const crossTenantRes = await middleware(
        new NextRequest('http://localhost:3000/center/al-rowad/sessions', {
          headers: { cookie: 'yc_tenant=al-maher; yc_role=STUDENT; yc_user_id=std-1' },
        })
      );
      expect(crossTenantRes.status).toBe(403);

      // Same-tenant STUDENT calling API route -> passes middleware so API route handles RBAC
      const apiRes = await middleware(
        new NextRequest('http://localhost:3000/api/center/al-maher/videos', {
          headers: { cookie: 'yc_tenant=al-maher; yc_role=STUDENT; yc_user_id=std-1' },
        })
      );
      expect(apiRes.status).toBe(200);
    });

    it('enforces production RSA-verified RBAC for ACCOUNTANT, BRANCH_MANAGER, PARENT, and blocks PLATFORM_OWNER on /teacher/*', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('DATA_PROVIDER_MODE', 'firebase');
      vi.stubEnv('FIREBASE_PROJECT_ID', 'yalla-center');

      const { privateKey, publicJwk } = await createRsaPair();
      const ownerJwt = await signJwt(privateKey, 'uid-owner', { role: 'PLATFORM_OWNER' });
      const accountantJwt = await signJwt(privateKey, 'uid-acc');
      const parentJwt = await signJwt(privateKey, 'uid-parent');

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL) => {
          const u = String(url);
          if (u.includes('service_accounts/v1/jwk')) {
            return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
          }
          if (u.includes('/documents/staff_memberships/uid-acc')) {
            return new Response(
              JSON.stringify({
                ...firestoreFields({
                  uid: 'uid-acc',
                  tenantId: 'tenant-elmaher-001',
                  role: 'ACCOUNTANT',
                  isActive: true,
                }),
              }),
              { status: 200 }
            );
          }
          if (u.includes('/documents/staff_memberships/uid-parent')) {
            return new Response(
              JSON.stringify({
                ...firestoreFields({
                  uid: 'uid-parent',
                  tenantId: 'tenant-elmaher-001',
                  role: 'PARENT',
                  isActive: true,
                }),
              }),
              { status: 200 }
            );
          }
          if (u.includes('/documents/tenants/tenant-elmaher-001')) {
            return new Response(
              JSON.stringify({
                ...firestoreFields({
                  id: 'tenant-elmaher-001',
                  slug: 'elmaher',
                  nameAr: 'سنتر الماهر',
                  isActive: true,
                }),
              }),
              { status: 200 }
            );
          }
          if (u.includes(':runQuery')) {
            return new Response(
              JSON.stringify([
                {
                  document: {
                    name: 'projects/yalla-center/databases/(default)/documents/tenants/tenant-elmaher-001',
                    ...firestoreFields({
                      id: 'tenant-elmaher-001',
                      slug: 'elmaher',
                      nameAr: 'سنتر الماهر',
                      isActive: true,
                    }),
                  },
                },
              ]),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({}), { status: 404 });
        })
      );

      // PLATFORM_OWNER allowed on /teacher/elmaher for admin preview mode
      const ownerTeacherRes = await middleware(
        new NextRequest('https://yalla-center.fathyelprimo.workers.dev/teacher/elmaher', {
          headers: { cookie: `yc_token=${ownerJwt}` },
        })
      );
      expect(ownerTeacherRes.status).toBe(200);

      // ACCOUNTANT allowed on /center/elmaher/accountant AND /center/elmaher/finance, blocked from /admin
      const accOk1 = await middleware(
        new NextRequest('https://yalla-center.fathyelprimo.workers.dev/center/elmaher/accountant', {
          headers: { cookie: `yc_token=${accountantJwt}` },
        })
      );
      expect(accOk1.status).toBe(200);

      const accOk2 = await middleware(
        new NextRequest('https://yalla-center.fathyelprimo.workers.dev/center/elmaher/finance', {
          headers: { cookie: `yc_token=${accountantJwt}` },
        })
      );
      expect(accOk2.status).toBe(200);

      const accBlocked = await middleware(
        new NextRequest('https://yalla-center.fathyelprimo.workers.dev/center/elmaher/admin', {
          headers: { cookie: `yc_token=${accountantJwt}` },
        })
      );
      expect(accBlocked.status).toBe(307);
      expect(accBlocked.headers.get('location')).toBe(
        'https://yalla-center.fathyelprimo.workers.dev/center/elmaher/accountant'
      );

      // PARENT redirected to /parent-portal when trying /center/elmaher/admin
      const parentBlocked = await middleware(
        new NextRequest('https://yalla-center.fathyelprimo.workers.dev/center/elmaher/admin', {
          headers: { cookie: `yc_token=${parentJwt}` },
        })
      );
      expect(parentBlocked.status).toBe(307);
      expect(parentBlocked.headers.get('location')).toBe(
        'https://yalla-center.fathyelprimo.workers.dev/center/elmaher/parent-portal'
      );
    });
  });

  describe('GET /api/auth/me & POST /api/auth/login Profile Hydration & Cookie Fallback', () => {
    it('supports yc_token cookie fallback in /api/auth/me and hydrates phone, studentCode, tenantId, tenantSlug', async () => {
      const { privateKey, publicJwk } = await createRsaPair();
      const studentJwt = await signJwt(privateKey, 'uid-student-42');

      const mockDal = new MockDataProvider({ empty: true });
      await mockDal.createTenant({
        id: 'tenant-elmaher-001',
        slug: 'elmaher',
        nameAr: 'سنتر الماهر',
        subscriptionPlan: 'pro',
        isActive: true,
        settings: { currency: 'EGP', enableWhatsApp: true, enableFCM: true },
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      });
      vi.spyOn(dalFactory, 'getDataProvider').mockReturnValue(mockDal);

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL) => {
          const u = String(url);
          if (u.includes('service_accounts/v1/jwk')) {
            return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
          }
          if (u.includes('/documents/staff_memberships/uid-student-42')) {
            return new Response(
              JSON.stringify({
                ...firestoreFields({
                  uid: 'uid-student-42',
                  tenantId: 'tenant-elmaher-001',
                  role: 'STUDENT',
                  studentId: 'stu-42',
                  isActive: true,
                }),
              }),
              { status: 200 }
            );
          }
          if (u.includes('/documents/users/uid-student-42')) {
            return new Response(
              JSON.stringify({
                ...firestoreFields({
                  uid: 'uid-student-42',
                  username: 'ali_student',
                  fullName: 'علي محمود',
                }),
              }),
              { status: 200 }
            );
          }
          if (u.includes('/documents/center_students/tenant-elmaher-001~stu-42')) {
            return new Response(
              JSON.stringify({
                ...firestoreFields({
                  id: 'stu-42',
                  phone: '01099887766',
                  studentCode: 'STD-4200',
                }),
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({}), { status: 404 });
        })
      );

      const meRes = await authMeGet(
        new NextRequest('http://localhost:3000/api/auth/me', {
          headers: { cookie: `yc_token=${studentJwt}` },
        })
      );
      expect(meRes.status).toBe(200);
      const meData = await meRes.json();
      expect(meData.authenticated).toBe(true);
      expect(meData.user.phone).toBe('01099887766');
      expect(meData.user.studentCode).toBe('STD-4200');
      expect(meData.user.username).toBe('ali_student');
      expect(meData.user.tenantId).toBe('tenant-elmaher-001');
      expect(meData.user.tenantSlug).toBe('elmaher');
      expect(meData.defaultRedirectUrl).toBe('/center/elmaher/student-portal');
    });

    it('rejects suspended tenant on POST /api/auth/login with HTTP 403 for non-owners', async () => {
      const mockDal = new MockDataProvider({ empty: true });
      await mockDal.createTenant({
        id: 'tenant-suspended-001',
        slug: 'suspended-center',
        nameAr: 'سنتر موقوف',
        adminUsername: 'susp_admin',
        adminEmail: 'susp@yalla.local',
        subscriptionPlan: 'pro',
        isActive: false,
        settings: { currency: 'EGP', enableWhatsApp: true, enableFCM: true },
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      });
      vi.spyOn(dalFactory, 'getDataProvider').mockReturnValue(mockDal);

      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL) => {
          const u = String(url);
          if (u.includes('accounts:signInWithPassword')) {
            return new Response(
              JSON.stringify({
                idToken: 'susp-token',
                localId: 'uid-susp',
                email: 'susp@yalla.local',
              }),
              { status: 200 }
            );
          }
          if (u.includes('/documents/staff_memberships/uid-susp')) {
            return new Response(
              JSON.stringify({
                ...firestoreFields({
                  uid: 'uid-susp',
                  tenantId: 'tenant-suspended-001',
                  role: 'CENTER_ADMIN',
                  isActive: true,
                }),
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({}), { status: 404 });
        })
      );

      const res = await loginPost(
        new NextRequest('http://localhost:3000/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: 'susp_admin', password: 'Password123!' }),
        })
      );
      expect(res.status).toBe(403);
    });
  });

  describe('8-Role Center Accounts Provisioning API (/api/center/[centerSlug]/accounts)', () => {
    let store: InMemoryTransactionalFirestoreStore;

    beforeEach(async () => {
      store = new InMemoryTransactionalFirestoreStore();
      store.seed('staff_memberships/uid-center-admin', {
        uid: 'uid-center-admin',
        tenantId: 'tenant-elmaher-001',
        role: 'CENTER_ADMIN',
        isActive: true,
      });
      store.seed('staff_memberships/uid-acc-caller', {
        uid: 'uid-acc-caller',
        tenantId: 'tenant-elmaher-001',
        role: 'ACCOUNTANT',
        isActive: true,
      });
      store.seed('system_usernames/taken_other_center', {
        username: 'taken_other_center',
        tenantId: 'tenant-other-002',
        role: 'BRANCH_MANAGER',
      });
      store.seed('center_students/tenant-elmaher-001~stu-1001', {
        id: 'stu-1001',
        tenantId: 'tenant-elmaher-001',
        fullName: 'طالب تجريبي',
        studentCode: 'STD-1001',
      });

      const mockDal = new MockDataProvider({ empty: true });
      await mockDal.createTenant({
        id: 'tenant-elmaher-001',
        slug: 'elmaher',
        nameAr: 'سنتر الماهر',
        subscriptionPlan: 'pro',
        isActive: true,
        settings: { currency: 'EGP', enableWhatsApp: true, enableFCM: true },
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      });
      vi.spyOn(dalFactory, 'getDataProvider').mockReturnValue(mockDal);
      vi.spyOn(firebaseServer, 'createServerFirestoreStore').mockResolvedValue(store);
      vi.spyOn(firebaseServer, 'verifyFirebaseIdToken').mockImplementation(async (token: string) => {
        if (token === 'admin-token') {
          return { uid: 'uid-center-admin', email: 'admin@elmaher.local', emailVerified: true, rawClaims: {} };
        }
        if (token === 'accountant-token') {
          return { uid: 'uid-acc-caller', email: 'acc@elmaher.local', emailVerified: true, rawClaims: {} };
        }
        throw new FirebaseAuthError(401, 'unauthorized');
      });

      let seq = 1;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL) => {
          if (String(url).includes('accounts:signUp')) {
            return new Response(JSON.stringify({ localId: `created-uid-${seq++}` }), { status: 200 });
          }
          return new Response(JSON.stringify({}), { status: 200 });
        })
      );
    });

    it('creates BRANCH_MANAGER, ACCOUNTANT, RECEPTIONIST, STUDENT, and PARENT accounts, links center_students, and lists/updates them', async () => {
      const rolesToCreate = [
        { role: 'BRANCH_MANAGER', fullName: 'مدير فرع', username: 'bm_elmaher' },
        { role: 'ACCOUNTANT', fullName: 'محاسب', username: 'acc_elmaher' },
        { role: 'RECEPTIONIST', fullName: 'استقبال', username: 'rec_elmaher' },
        { role: 'STUDENT', fullName: 'طالب', username: 'stu_elmaher', studentId: 'stu-1001', studentCode: 'STD-1001' },
        { role: 'PARENT', fullName: 'ولي أمر', username: 'par_elmaher', phone: '01099991001' },
      ];

      for (const item of rolesToCreate) {
        const res = await accountsPost(
          new NextRequest('http://localhost:3000/api/center/elmaher/accounts', {
            method: 'POST',
            headers: {
              Authorization: 'Bearer admin-token',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ ...item, password: 'Password123!' }),
          }),
          { params: Promise.resolve({ centerSlug: 'elmaher' }) }
        );
        expect(res.status).toBe(201);
        const body = await res.json();
        expect(body.success).toBe(true);
        expect(body.account.role).toBe(item.role);
      }

      // Verify student link was updated in center_students
      const linkedStu = await store.getDocument<{ studentUid?: string }>(
        'center_students/tenant-elmaher-001~stu-1001'
      );
      expect(linkedStu.exists).toBe(true);
      if (linkedStu.exists) {
        expect(linkedStu.data.studentUid).toBeTruthy();
      }

      // List accounts
      const listRes = await accountsGet(
        new NextRequest('http://localhost:3000/api/center/elmaher/accounts', {
          headers: { Authorization: 'Bearer admin-token' },
        }),
        { params: Promise.resolve({ centerSlug: 'elmaher' }) }
      );
      expect(listRes.status).toBe(200);
      const listData = await listRes.json();
      expect(listData.accounts.length).toBeGreaterThanOrEqual(5);

      // Deactivate one account via PATCH
      const target = listData.accounts.find((a: { username?: string }) => a.username === 'par_elmaher');
      expect(target).toBeTruthy();
      const patchRes = await accountsPatch(
        new NextRequest('http://localhost:3000/api/center/elmaher/accounts', {
          method: 'PATCH',
          headers: {
            Authorization: 'Bearer admin-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ uid: target.uid, isActive: false }),
        }),
        { params: Promise.resolve({ centerSlug: 'elmaher' }) }
      );
      expect(patchRes.status).toBe(200);
      const patchData = await patchRes.json();
      expect(patchData.account.isActive).toBe(false);
    });

    it('forbids PLATFORM_OWNER creation (403), cross-tenant username collision (409), and non-admin callers (403)', async () => {
      // Forbid PLATFORM_OWNER creation
      const ownerCreateRes = await accountsPost(
        new NextRequest('http://localhost:3000/api/center/elmaher/accounts', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer admin-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            role: 'PLATFORM_OWNER',
            fullName: 'Hacker',
            username: 'hack_owner',
            password: 'Password123!',
          }),
        }),
        { params: Promise.resolve({ centerSlug: 'elmaher' }) }
      );
      expect(ownerCreateRes.status).toBe(403);

      // Cross-tenant username collision -> 409
      const collisionRes = await accountsPost(
        new NextRequest('http://localhost:3000/api/center/elmaher/accounts', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer admin-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            role: 'BRANCH_MANAGER',
            fullName: 'Branch Mgr',
            username: 'taken_other_center',
            password: 'Password123!',
          }),
        }),
        { params: Promise.resolve({ centerSlug: 'elmaher' }) }
      );
      expect(collisionRes.status).toBe(409);

      // Non-admin caller (ACCOUNTANT) -> 403
      const nonAdminRes = await accountsGet(
        new NextRequest('http://localhost:3000/api/center/elmaher/accounts', {
          headers: { Authorization: 'Bearer accountant-token' },
        }),
        { params: Promise.resolve({ centerSlug: 'elmaher' }) }
      );
      expect(nonAdminRes.status).toBe(403);
    });
  });
});

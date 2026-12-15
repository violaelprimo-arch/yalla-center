import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { MockDataProvider } from '@/lib/dal/mock-data';
import { POST as loginHandler } from '@/app/api/auth/login/route';
import { POST as resetPasswordHandler } from '@/app/api/auth/reset-password/route';
import { GET as checkUsernameHandler } from '@/app/api/center/[centerSlug]/teachers/check-username/route';
import { saveTeacherProfile } from '@/lib/firebase/teacher-service';
import { InMemoryTransactionalFirestoreStore } from '../helpers/in-memory-firestore';
import { emptyTeacherInput, type TeacherInput } from '@/lib/teachers/profile';
import { FirestoreRestClient } from '@/lib/firebase/firestore-rest';
import { FirestoreDataProvider } from '@/lib/dal/firestore-provider';
import { resolveUsernameCandidateEmails } from '@/lib/auth/username-resolution';
import * as usernameDirectory from '@/lib/auth/username-resolution';
import * as dalFactory from '@/lib/dal/factory';

describe('Firebase Auth, Clean Data & Empty States Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('does not blame the password when the username directory fails and the fallback is rejected', async () => {
    vi.spyOn(dalFactory, 'getDataProvider').mockReturnValue(new MockDataProvider({ empty: true }));
    vi.spyOn(usernameDirectory, 'lookupSystemUsernameRecord').mockRejectedValue(new Error('directory unavailable'));
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }, { status: 400 })));
    try {
      const response = await loginHandler(new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'owner', password: 'fixture-only' }),
      }));
      expect(response.status).toBe(503);
      expect((await response.json()).error).toContain('البريد الإلكتروني المسجل');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ['INVALID_PASSWORD', 400, 401],
    ['API_KEY_INVALID', 400, 503],
    ['OPERATION_NOT_ALLOWED', 400, 503],
    ['USER_DISABLED', 400, 403],
    ['RESOURCE_EXHAUSTED', 429, 429],
  ] as const)('classifies provider response %s', async (message, status, expected) => {
    vi.spyOn(dalFactory, 'getDataProvider').mockReturnValue(new MockDataProvider({ empty: true }));
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message } }, { status })));
    try {
      const response = await loginHandler(new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: message + '@example.invalid', password: 'fixture-only' }),
      }));
      expect(response.status).toBe(expected);
      expect((await response.json()).error).not.toContain(message);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('TASK 2 — Clean Data & Empty Database Behavior', () => {
    it('initializes zero business records when operational fixtures are disabled', () => {
      const cleanDal = new MockDataProvider({ empty: true });

      expect(cleanDal.tenants).toHaveLength(0);
      expect(cleanDal.users).toHaveLength(0);
      expect(cleanDal.subjects).toHaveLength(0);
      expect(cleanDal.groups).toHaveLength(0);
      expect(cleanDal.sessions).toHaveLength(0);
      expect(cleanDal.enrollments).toHaveLength(0);
      expect(cleanDal.attendance).toHaveLength(0);
      expect(cleanDal.invoices).toHaveLength(0);
      expect(cleanDal.payments).toHaveLength(0);
      expect(cleanDal.expenses).toHaveLength(0);
      expect(cleanDal.materials).toHaveLength(0);
      expect(cleanDal.exams).toHaveLength(0);
    });

    it('allows platform owner to create the first center in an empty database', async () => {
      const cleanDal = new MockDataProvider({ empty: true });
      expect(await cleanDal.getTenants()).toHaveLength(0);

      const created = await cleanDal.createTenant({
        id: 'tenant-new-001',
        slug: 'future-center',
        nameAr: 'سنتر المستقبل التعليمي',
        nameEn: 'Future Educational Center',
        subscriptionPlan: 'pro',
        isActive: true,
        settings: {
          currency: 'EGP',
          enableWhatsApp: true,
          enableFCM: true,
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      expect(created.slug).toBe('future-center');
      const allTenants = await cleanDal.getTenants();
      expect(allTenants).toHaveLength(1);
      expect(allTenants[0].nameAr).toBe('سنتر المستقبل التعليمي');

      // Verify default stages were initialized for the new center
      const stages = await cleanDal.getStages('tenant-new-001');
      expect(stages.length).toBeGreaterThan(0);
    });
  });

  describe('TASK 3 & TASK 5 — Secure Login & Username Identity Toolkit Integration', () => {
    it('rejects invalid credentials with user-friendly Arabic error message', async () => {
      vi.spyOn(usernameDirectory, 'lookupSystemUsernameRecord').mockResolvedValue({email: 'wrong_user@example.invalid'});
      // Mock fetch to Identity Toolkit returning INVALID_LOGIN_CREDENTIALS
      const originalFetch = global.fetch;
      global.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes('accounts:signInWithPassword')) {
          return new Response(
            JSON.stringify({
              error: { message: 'INVALID_LOGIN_CREDENTIALS' },
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return originalFetch(url, init);
      });

      const req = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'wrong_user',
          password: 'wrong_password',
        }),
      });

      const res = await loginHandler(req);
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toBe('اسم المستخدم أو كلمة المرور غير صحيحة');

      global.fetch = originalFetch;
    });

    it('resolves authenticated teacher role from verified staff_memberships and directs to teacher portal', async () => {
      const originalFetch = global.fetch;
      global.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes('accounts:signInWithPassword')) {
          return new Response(
            JSON.stringify({
              idToken: 'mock-id-token',
              localId: 'firebase-teacher-uid',
              email: 'ahmed+al-maher@teachers.yalla-center.invalid',
              displayName: 'أحمد محمود',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (String(url).includes('/documents/staff_memberships/firebase-teacher-uid')) {
          return new Response(
            JSON.stringify({
              name: 'projects/yalla-center/databases/(default)/documents/staff_memberships/firebase-teacher-uid',
              fields: {
                uid: { stringValue: 'firebase-teacher-uid' },
                tenantId: { stringValue: 'tenant-maher-001' },
                role: { stringValue: 'TEACHER' },
                isActive: { booleanValue: true },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return originalFetch(url, init);
      });

      const req = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'ahmed',
          password: 'Password123!',
        }),
      });

      const res = await loginHandler(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.authenticated).toBe(true);
      expect(data.user.role).toBe('TEACHER');
      expect(data.user.email).toBe('ahmed+al-maher@teachers.yalla-center.invalid');
      expect(data.defaultRedirectUrl).toBe('/teacher/al-maher');

      global.fetch = originalFetch;
    });

    it('rejects unverified staff or owner@ email prefix escalation without verified membership (HTTP 403)', async () => {
      const originalFetch = global.fetch;
      global.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes('accounts:signInWithPassword')) {
          return new Response(
            JSON.stringify({
              idToken: 'mock-spoof-token',
              localId: 'unverified-owner-prefix-uid',
              email: 'owner@evil-example.com',
              displayName: 'Fake Owner',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (String(url).includes('/documents/staff_memberships/')) {
          return new Response(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND' } }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return originalFetch(url, init);
      });

      const req = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: 'owner@evil-example.com',
          password: 'Password123!',
        }),
      });

      const res = await loginHandler(req);
      expect(res.status).toBe(403);
      global.fetch = originalFetch;
    });

    it('enforces rate limiting on rapid repeated requests', async () => {
      const originalFetch = global.fetch;
      global.fetch = vi.fn(async () => {
        return new Response(
          JSON.stringify({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      });

      let lastRes: Response | null = null;
      for (let i = 0; i < 6; i++) {
        const req = new NextRequest('http://localhost:3000/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': '198.51.100.42',
          },
          body: JSON.stringify({
            identifier: 'rate_limit_test',
            password: 'wrong_pass',
          }),
        });
        lastRes = await loginHandler(req);
      }

      expect(lastRes).not.toBeNull();
      expect(lastRes?.status).toBe(429);
      const data = await lastRes?.json();
      expect(data.error).toContain('تم تجاوز الحد المسموح');

      global.fetch = originalFetch;
    });

    it('handles password reset recovery request without user enumeration', async () => {
      const originalFetch = global.fetch;
      global.fetch = vi.fn(async (url: RequestInfo | URL) => {
        if (String(url).includes('accounts:sendOobCode')) {
          return new Response(JSON.stringify({ email: 'user@example.com' }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      });

      const req = new NextRequest('http://localhost:3000/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'teacher_user' }),
      });

      const res = await resetPasswordHandler(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.message).toContain('إذا كان هذا الحساب مسجلاً');

      global.fetch = originalFetch;
    });
  });

  describe('TASK 4 — Teacher Registration & Username Uniqueness', () => {
    it('validates username syntax in check-username endpoint', async () => {
      const invalidReq = new NextRequest(
        'http://localhost:3000/api/center/al-maher/teachers/check-username?username=ab'
      );
      const res = await checkUsernameHandler(invalidReq, { params: { centerSlug: 'al-maher' } });
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.available).toBe(false);

      const validReq = new NextRequest(
        'http://localhost:3000/api/center/al-maher/teachers/check-username?username=math_star_2026'
      );
      const validRes = await checkUsernameHandler(validReq, { params: { centerSlug: 'al-maher' } });
      expect(validRes.status).toBe(200);
      const validData = await validRes.json();
      expect(validData.available).toBe(true);
    });

    it('provisions teacher with username and writes system_usernames and staff_memberships', async () => {
      const dal = new MockDataProvider();
      const store = new InMemoryTransactionalFirestoreStore();
      const tenant = (await dal.getTenantBySlug('al-maher'))!;
      const context = { dal, store, tenant };

      const provisionMock = vi.fn(async () => undefined);

      const input: TeacherInput = {
        ...emptyTeacherInput,
        fullName: 'أحمد سعيد',
        phone: '01012345678',
        login: { mode: 'username', username: 'ahmed_unique' },
        subjectIds: ['sub-math-3sec'],
        contracts: [{ level: '3_sec', model: 'fixed_session', value: 200 }],
      };

      const saved = await saveTeacherProfile(
        context,
        'teacher-11111111-2222-3333-4444-555555555555',
        0,
        input,
        'Secret123456!',
        provisionMock
      );

      expect(saved.fullName).toBe('أحمد سعيد');
      expect(provisionMock).toHaveBeenCalledTimes(1);

      // Verify system_usernames doc was written
      const usernameDoc = await store.getDocument<{ username: string; uid: string }>('system_usernames/ahmed_unique');
      expect(usernameDoc.exists).toBe(true);
      if (usernameDoc.exists) {
        expect(usernameDoc.data.username).toBe('ahmed_unique');

        // Verify staff_memberships doc was written
        const membershipDoc = await store.getDocument<{ role: string; isActive: boolean }>(`staff_memberships/${usernameDoc.data.uid}`);
        expect(membershipDoc.exists).toBe(true);
        if (membershipDoc.exists) {
          expect(membershipDoc.data.role).toBe('TEACHER');
          expect(membershipDoc.data.isActive).toBe(true);
        }
      }

      // Attempting to register another teacher with the same username must fail with 409
      const secondInput: TeacherInput = {
        ...input,
        fullName: 'محمود أحمد',
        phone: '01099998888',
      };

      await expect(
        saveTeacherProfile(context, 'teacher-22222222-3333-4444-5555-666666666666', 0, secondInput, 'AnotherPass123!', provisionMock)
      ).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('TASK 3 — FirestoreRestClient fetch binding & createStudent studentCode preservation', () => {
    it('invokes fetchImpl with globalThis receiver rather than the FirestoreRestClient instance', async () => {
      let observedThis: unknown = undefined;
      const strictFetchImpl = function (this: unknown, _input: RequestInfo | URL, _init?: RequestInit) {
        observedThis = this;
        return Promise.resolve(
          new Response(JSON.stringify({ name: 'projects/test/databases/(default)/documents/tenants/t1', fields: {} }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        );
      };

      const client = new FirestoreRestClient({
        projectId: 'test-project',
        accessToken: 'test-token',
        fetchImpl: strictFetchImpl as typeof fetch,
      });

      const doc = await client.getDocument('tenants/t1');
      expect(doc.exists).toBe(true);
      expect(observedThis).toBe(globalThis);
      expect(observedThis).not.toBe(client);
    });

    it('preserves user-provided studentCode and avatarUrl when creating a student via FirestoreDataProvider', async () => {
      let capturedCommitBody: string | undefined;
      const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedCommitBody = typeof init?.body === 'string' ? init.body : undefined;
        return new Response(JSON.stringify({ writeResults: [{}] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      });

      vi.stubGlobal('fetch', mockFetch);
      try {
        const provider = new FirestoreDataProvider({ callerIdToken: 'test-token' });
        const created = await provider.createStudent('tenant-elmaher-001', {
          fullName: 'مريم محمد عبد الفتاح',
          phone: '01140146898',
          stage: 'high',
          grade: 'الصف الثالث الثانوي',
          division: 'علمي رياضة',
          studentCode: '054-3240',
          avatarUrl: 'https://example.com/avatar.png',
          guardianName: 'محمد عبد الفتاح',
          guardianPhone: '01126250744',
        });

        expect(created.studentCode).toBe('054-3240');
        expect(created.avatarUrl).toBe('https://example.com/avatar.png');
        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(capturedCommitBody).toBeTruthy();
        const parsed = JSON.parse(capturedCommitBody!);
        expect(parsed.writes[0].update.fields.studentCode.stringValue).toBe('054-3240');
        expect(parsed.writes[0].update.fields.avatarUrl.stringValue).toBe('https://example.com/avatar.png');
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe('TASK 4 — Center adminUsername & multi-tenant username login resolution', () => {
    it('resolves center adminUsername and multi-tenant teacher fallback emails in priority order', async () => {
      const resolvedAdmin = await resolveUsernameCandidateEmails({
        identifier: 'Elmaher',
        tenants: [
          {
            id: 'tenant-other-001',
            slug: 'other-center',
            nameAr: 'سنتر آخر',
            subscriptionPlan: 'pro',
            isActive: true,
            settings: { currency: 'EGP', enableWhatsApp: true, enableFCM: true },
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
          {
            id: 'tenant-elmaher-001',
            slug: 'elmaher',
            nameAr: 'سنتر الماهر',
            adminUsername: 'elmaher',
            adminEmail: 'admin_elmaher@elmaher.yallacenter.local',
            subscriptionPlan: 'pro',
            isActive: true,
            settings: { currency: 'EGP', enableWhatsApp: true, enableFCM: true },
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
        ],
        lookupSystemUsername: async () => null,
      });

      expect(resolvedAdmin.mappedTenantSlug).toBe('elmaher');
      expect(resolvedAdmin.candidates[0]).toBe('admin_elmaher@elmaher.yallacenter.local');
      expect(resolvedAdmin.candidates).toContain('elmaher+elmaher@teachers.yalla-center.invalid');
      expect(resolvedAdmin.candidates).toContain('elmaher+al-maher@teachers.yalla-center.invalid');
      expect(resolvedAdmin.candidates).toContain('elmaher+other-center@teachers.yalla-center.invalid');
    });

    it('authenticates center admin when logging in with adminUsername mapped to adminEmail', async () => {
      const mockDal = new MockDataProvider({ empty: true });
      await mockDal.createTenant({
        id: 'tenant-elmaher-001',
        slug: 'elmaher',
        nameAr: 'سنتر الماهر',
        adminUsername: 'elmaher',
        adminEmail: 'admin_elmaher@elmaher.yallacenter.local',
        subscriptionPlan: 'pro',
        isActive: true,
        settings: { currency: 'EGP', enableWhatsApp: true, enableFCM: true },
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      });
      vi.spyOn(dalFactory, 'getDataProvider').mockReturnValue(mockDal);

      const attemptedEmails: string[] = [];
      const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes('accounts:signInWithPassword')) {
          const parsedBody = JSON.parse(String(init?.body || '{}')) as { email?: string };
          attemptedEmails.push(parsedBody.email || '');
          if (parsedBody.email === 'admin_elmaher@elmaher.yallacenter.local') {
            return new Response(
              JSON.stringify({
                idToken: 'mock-admin-id-token',
                localId: 'firebase-elmaher-admin-uid',
                email: 'admin_elmaher@elmaher.yallacenter.local',
                displayName: 'مدير سنتر الماهر',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(
            JSON.stringify({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (String(url).includes('/documents/staff_memberships/firebase-elmaher-admin-uid')) {
          return new Response(
            JSON.stringify({
              name: 'projects/yalla-center/databases/(default)/documents/staff_memberships/firebase-elmaher-admin-uid',
              fields: {
                uid: { stringValue: 'firebase-elmaher-admin-uid' },
                tenantId: { stringValue: 'tenant-elmaher-001' },
                role: { stringValue: 'CENTER_ADMIN' },
                isActive: { booleanValue: true },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected fetch URL in login test: ${String(url)}`);
      });

      vi.stubGlobal('fetch', mockFetch);
      try {
        const req = new NextRequest('http://localhost:3000/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: 'elmaher',
            password: 'AdminPassword123!',
          }),
        });

        const res = await loginHandler(req);
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.authenticated).toBe(true);
        expect(data.user.role).toBe('CENTER_ADMIN');
        expect(data.user.email).toBe('admin_elmaher@elmaher.yallacenter.local');
        expect(data.defaultRedirectUrl).toBe('/center/elmaher');
        expect(attemptedEmails[0]).toBe('admin_elmaher@elmaher.yallacenter.local');
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});

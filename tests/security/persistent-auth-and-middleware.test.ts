import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { middleware } from '@/middleware';
import { POST as sessionPost } from '@/app/api/auth/session/route';
import {
  clearFirebaseServerCachesForTests,
  FirebaseAuthError,
  verifyFirebaseIdToken,
} from '@/lib/firebase/server';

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
  pubJwk.kid = 'kid-persistent-test';
  pubJwk.alg = 'RS256';
  pubJwk.use = 'sig';
  return { privateKey: keyPair.privateKey, publicJwk: pubJwk };
}

async function signJwt(
  privateKey: CryptoKey,
  payload: Record<string, unknown>,
  kid = 'kid-persistent-test'
): Promise<string> {
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const body = base64Url(JSON.stringify(payload));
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

describe('Persistent Auth, /api/auth/session, and Edge Middleware Refresh Handoff', () => {
  beforeEach(() => {
    clearFirebaseServerCachesForTests();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('distinguishes genuine expired RS256 tokens from forged expired tokens', async () => {
    const { privateKey, publicJwk } = await createRsaPair();
    const attacker = await createRsaPair();
    const nowSec = 1_800_000_000;

    const genuineExpiredJwt = await signJwt(privateKey, {
      iss: 'https://securetoken.google.com/yalla-center',
      aud: 'yalla-center',
      sub: 'uid-zizo',
      iat: nowSec - 7200,
      auth_time: nowSec - 7200,
      exp: nowSec - 3600,
    });

    const forgedExpiredJwt = await signJwt(attacker.privateKey, {
      iss: 'https://securetoken.google.com/yalla-center',
      aud: 'yalla-center',
      sub: 'uid-zizo',
      iat: nowSec - 7200,
      auth_time: nowSec - 7200,
      exp: nowSec - 3600,
    });

    // Strict verification MUST reject expired genuine token with TOKEN_EXPIRED
    await expect(
      verifyFirebaseIdToken(genuineExpiredJwt, {
        projectId: 'yalla-center',
        nowSec,
        jwksOverride: [publicJwk],
      })
    ).rejects.toMatchObject({ name: 'FirebaseAuthError', code: 'TOKEN_EXPIRED', status: 401 });

    // Strict verification MUST reject forged expired token with INVALID_TOKEN (signature verified BEFORE exp!)
    await expect(
      verifyFirebaseIdToken(forgedExpiredJwt, {
        projectId: 'yalla-center',
        nowSec,
        jwksOverride: [publicJwk],
      })
    ).rejects.toMatchObject({ name: 'FirebaseAuthError', code: 'INVALID_TOKEN', status: 401 });

    // Grace verification allows genuine expired token for refresh handoff, STILL rejects forged token
    const graceVerified = await verifyFirebaseIdToken(genuineExpiredJwt, {
      projectId: 'yalla-center',
      nowSec,
      allowExpiredGraceSeconds: 86400 * 30,
      jwksOverride: [publicJwk],
    });
    expect(graceVerified.uid).toBe('uid-zizo');

    await expect(
      verifyFirebaseIdToken(forgedExpiredJwt, {
        projectId: 'yalla-center',
        nowSec,
        allowExpiredGraceSeconds: 86400 * 30,
        jwksOverride: [publicJwk],
      })
    ).rejects.toBeInstanceOf(FirebaseAuthError);
  });

  it('redirects idle-expired genuine cookie on /teacher/elmaher to /auth/refresh while forged cookie goes to /login', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DATA_PROVIDER_MODE', 'firebase');
    vi.stubEnv('FIREBASE_PROJECT_ID', 'yalla-center');

    const { privateKey, publicJwk } = await createRsaPair();
    const attacker = await createRsaPair();
    const nowSec = Math.floor(Date.now() / 1000);

    const genuineExpiredJwt = await signJwt(privateKey, {
      iss: 'https://securetoken.google.com/yalla-center',
      aud: 'yalla-center',
      sub: 'uid-zizo',
      iat: nowSec - 7200,
      auth_time: nowSec - 7200,
      exp: nowSec - 600,
    });

    const forgedExpiredJwt = await signJwt(attacker.privateKey, {
      iss: 'https://securetoken.google.com/yalla-center',
      aud: 'yalla-center',
      sub: 'uid-zizo',
      iat: nowSec - 7200,
      auth_time: nowSec - 7200,
      exp: nowSec - 600,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url);
        if (u.includes('service_accounts/v1/jwk')) {
          return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: { message: 'unexpected' } }), { status: 404 });
      })
    );

    const expiredPageRes = await middleware(
      new NextRequest('https://yalla-center.fathyelprimo.workers.dev/teacher/elmaher', {
        headers: { cookie: `yc_token=${genuineExpiredJwt}` },
      })
    );
    expect(expiredPageRes.status).toBe(307);
    expect(expiredPageRes.headers.get('location')).toContain('/auth/refresh?next=%2Fteacher%2Felmaher');

    // Forged expired token MUST go to /login, NOT /auth/refresh
    const forgedPageRes = await middleware(
      new NextRequest('https://yalla-center.fathyelprimo.workers.dev/teacher/elmaher', {
        headers: { cookie: `yc_token=${forgedExpiredJwt}` },
      })
    );
    expect(forgedPageRes.status).toBe(307);
    expect(forgedPageRes.headers.get('location')).toContain('/login');

    // Protected API route handler MUST reject expired Bearer token with 401 JSON
    const { GET: teachersGet } = await import('@/app/api/center/[centerSlug]/teachers/route');
    const expiredApiRes = await teachersGet(
      new NextRequest('https://yalla-center.fathyelprimo.workers.dev/api/center/elmaher/teachers?view=portal', {
        headers: { Authorization: `Bearer ${genuineExpiredJwt}` },
      }),
      { params: Promise.resolve({ centerSlug: 'elmaher' }) }
    );
    expect(expiredApiRes.status).toBe(401);
  });

  it('POST /api/auth/session refreshes HttpOnly yc_token cookie for active staff and rejects deactivated accounts', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DATA_PROVIDER_MODE', 'firebase');
    vi.stubEnv('FIREBASE_PROJECT_ID', 'yalla-center');

    const { privateKey, publicJwk } = await createRsaPair();
    const nowSec = Math.floor(Date.now() / 1000);
    const validJwt = await signJwt(privateKey, {
      iss: 'https://securetoken.google.com/yalla-center',
      aud: 'yalla-center',
      sub: 'uid-zizo',
      iat: nowSec - 10,
      auth_time: nowSec - 10,
      exp: nowSec + 3600,
    });

    let membershipActive = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url);
        if (u.includes('service_accounts/v1/jwk')) {
          return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
        }
        if (u.includes('/documents/staff_memberships/uid-zizo')) {
          return new Response(
            JSON.stringify({
              name: 'projects/yalla-center/databases/(default)/documents/staff_memberships/uid-zizo',
              ...firestoreFields({
                uid: 'uid-zizo',
                tenantId: 'tenant-elmaher-001',
                role: 'TEACHER',
                isActive: membershipActive,
              }),
            }),
            { status: 200 }
          );
        }
        if (u.includes('/documents/tenants/tenant-elmaher-001')) {
          return new Response(
            JSON.stringify({
              name: 'projects/yalla-center/databases/(default)/documents/tenants/tenant-elmaher-001',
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
        return new Response(JSON.stringify({}), { status: 404 });
      })
    );

    const okRes = await sessionPost(
      new NextRequest('https://yalla-center.fathyelprimo.workers.dev/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: validJwt }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.authenticated).toBe(true);
    expect(okJson.tenantSlug).toBe('elmaher');
    expect(okRes.headers.get('set-cookie')).toContain(`yc_token=${validJwt}`);

    membershipActive = false;
    const revokedRes = await sessionPost(
      new NextRequest('https://yalla-center.fathyelprimo.workers.dev/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: validJwt }),
      })
    );
    expect(revokedRes.status).toBe(403);
  });
});

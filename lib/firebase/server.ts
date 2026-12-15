import type { UserRole } from '@/lib/dal/types';
import {
  FirestoreHttpError,
  FirestoreRestClient,
  type FirestoreWriteOperation,
  type StructuredFilter,
} from './firestore-rest';

const GOOGLE_SECURE_TOKEN_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const FIREBASE_APPCHECK_JWKS_URL = 'https://firebaseappcheck.googleapis.com/v1/jwks';
const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  rawClaims: Record<string, unknown>;
}

export interface StaffMembershipRecord {
  uid: string;
  email?: string;
  displayName?: string;
  tenantId: string;
  role: UserRole;
  branchIds?: string[];
  teacherId?: string;
  studentId?: string;
  isActive: boolean;
}

export interface VerifyTokenOptions {
  projectId?: string;
  nowSec?: number;
  allowExpiredGraceSeconds?: number;
  fetchImpl?: typeof fetch;
  jwksOverride?: JsonWebKeyWithKid[];
}

export interface JsonWebKeyWithKid extends JsonWebKey {
  kid?: string;
}

interface JwksCacheEntry {
  keys: JsonWebKeyWithKid[];
  expiresAtMs: number;
}

let jwksCache: JwksCacheEntry | null = null;
const serviceAccountTokenCache = new Map<string, { token: string; expiresAtMs: number }>();

export function clearFirebaseServerCachesForTests(): void {
  jwksCache = null;
  serviceAccountTokenCache.clear();
}

export function hasPlatformOwnerClaim(rawClaims?: Record<string, unknown>): boolean {
  if (!rawClaims) return false;
  return rawClaims.role === 'PLATFORM_OWNER' || rawClaims.isPlatformOwner === true;
}

export async function resolveVerifiedMembership(
  store: ILessonScoreStore,
  uid: string,
  rawClaims?: Record<string, unknown>
): Promise<StaffMembershipRecord | null> {
  try {
    const fetched = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${uid}`);
    if (fetched.exists && fetched.data?.isActive) {
      return fetched.data;
    }
  } catch {
    // ignore read failure and check explicit signed custom claims only
  }
  if (hasPlatformOwnerClaim(rawClaims)) {
    return {
      uid,
      tenantId: '',
      role: 'PLATFORM_OWNER',
      isActive: true,
    };
  }
  return null;
}

export function getFirebaseProjectId(): string {
  return (
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    'yalla-center'
  );
}

export function getFirebaseApiKey(): string {
  return (
    process.env.FIREBASE_API_KEY?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ||
    'AIzaSyCcKNXipMYZlwaZRYFKYqEFZnAxo1lwsB4'
  );
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const bytes = base64UrlToUint8Array(segment);
  const jsonText = new TextDecoder().decode(bytes);
  return JSON.parse(jsonText) as T;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function stringToBase64Url(str: string): string {
  return uint8ArrayToBase64Url(new TextEncoder().encode(str));
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const normalized = pem.replace(/\\n/g, '\n');
  const base64Body = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(base64Body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  return match ? Math.max(60, Number(match[1])) : 3600;
}

async function fetchGoogleJwks(
  fetchImpl: typeof fetch,
  forceRefresh = false
): Promise<JsonWebKeyWithKid[]> {
  const nowMs = Date.now();
  if (!forceRefresh && jwksCache && jwksCache.expiresAtMs > nowMs) {
    return jwksCache.keys;
  }

  const res = await fetchImpl(GOOGLE_SECURE_TOKEN_JWKS_URL, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`فشل تحميل مفاتيح التحقق العامة من Firebase (${res.status})`);
  }
  const body = (await res.json()) as { keys?: JsonWebKeyWithKid[] };
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new Error('استجابة مفاتيح التحقق من Firebase غير صالحة');
  }
  const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
  jwksCache = {
    keys: body.keys,
    expiresAtMs: nowMs + maxAgeSec * 1000,
  };
  return body.keys;
}

export class FirebaseAuthError extends Error {
  status: 401 | 403 | 503;
  code: string;

  constructor(status: 401 | 403 | 503, message: string, code = 'AUTH_ERROR') {
    super(message);
    this.name = 'FirebaseAuthError';
    this.status = status;
    this.code = code;
  }
}

export function extractBearerToken(authorizationHeader: string | null): string | null {
  if (!authorizationHeader) return null;
  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  options: VerifyTokenOptions = {}
): Promise<VerifiedFirebaseToken> {
  if (!idToken || typeof idToken !== 'string') {
    throw new FirebaseAuthError(401, 'يلزم تقديم رمز جلسة Firebase صالح');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new FirebaseAuthError(401, 'صيغة رمز جلسة Firebase غير صالحة');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
    payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  } catch {
    throw new FirebaseAuthError(401, 'تعذّر فك ترميز رمز جلسة Firebase');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new FirebaseAuthError(401, 'خوارزمية توقيع رمز Firebase غير معتمدة');
  }

  const projectId = options.projectId || getFirebaseProjectId();
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) {
    throw new FirebaseAuthError(401, 'رمز الجلسة غير صادر لمشروع يلا سنتر المطلوب');
  }
  if (payload.iss !== expectedIssuer) {
    throw new FirebaseAuthError(401, 'مصدر رمز جلسة Firebase غير موثوق');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new FirebaseAuthError(401, 'معرّف مستخدم Firebase مفقود');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new FirebaseAuthError(401, 'توقيت إصدار رمز الجلسة غير صالح', 'INVALID_TOKEN');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new FirebaseAuthError(401, 'توقيت مصادقة Firebase غير صالح', 'INVALID_TOKEN');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  let jwk: JsonWebKeyWithKid | undefined;
  if (options.jwksOverride) {
    jwk = options.jwksOverride.find((item) => item.kid === header.kid);
  } else {
    let keys = await fetchGoogleJwks(fetchImpl, false);
    jwk = keys.find((item) => item.kid === header.kid);
    if (!jwk) {
      keys = await fetchGoogleJwks(fetchImpl, true);
      jwk = keys.find((item) => item.kid === header.kid);
    }
  }

  if (!jwk) {
    throw new FirebaseAuthError(401, 'مفتاح التحقق لرمز Firebase غير معروف أو منتهي الصلاحية', 'INVALID_TOKEN');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signatureBytes = base64UrlToUint8Array(signatureB64);
  const signatureCopy = new Uint8Array(signatureBytes.length);
  signatureCopy.set(signatureBytes);

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signatureCopy.buffer,
    signingInput
  );

  if (!valid) {
    throw new FirebaseAuthError(401, 'توقيع جلسة Firebase غير صحيح', 'INVALID_TOKEN');
  }

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    const grace = options.allowExpiredGraceSeconds ?? 0;
    const withinGrace = grace > 0 && typeof payload.exp === 'number' && payload.exp > nowSec - grace;
    if (!withinGrace) {
      throw new FirebaseAuthError(401, 'انتهت صلاحية جلسة Firebase؛ يرجى تسجيل الدخول مجدداً', 'TOKEN_EXPIRED');
    }
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    rawClaims: payload,
  };
}

async function resolveAdminCredentialEnv(): Promise<{ clientEmail: string; privateKey: string }> {
  let clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL?.trim() || '';
  let privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.trim() || '';
  if (!clientEmail || !privateKey) {
    try {
      const { getCloudflareContext } = await import('@opennextjs/cloudflare');
      const ctx = await getCloudflareContext({ async: true });
      const env = ctx?.env as unknown as Record<string, unknown> | undefined;
      if (!clientEmail && typeof env?.FIREBASE_ADMIN_CLIENT_EMAIL === 'string') {
        clientEmail = env.FIREBASE_ADMIN_CLIENT_EMAIL.trim();
      }
      if (!privateKey && typeof env?.FIREBASE_ADMIN_PRIVATE_KEY === 'string') {
        privateKey = env.FIREBASE_ADMIN_PRIVATE_KEY.trim();
      }
    } catch {
      // Ignore outside Cloudflare runtime (tests / local Node)
    }
  }
  return { clientEmail, privateKey };
}

export async function getServiceAccountAccessToken(
  fetchImpl: typeof fetch = fetch,
  scope = 'https://www.googleapis.com/auth/datastore'
): Promise<string | null> {
  const { clientEmail, privateKey } = await resolveAdminCredentialEnv();
  if (!clientEmail || !privateKey) {
    return null;
  }

  const cacheKey = `${clientEmail}:${privateKey.length}:${scope}`;
  const nowMs = Date.now();
  const cachedToken = serviceAccountTokenCache.get(cacheKey);
  if (cachedToken && cachedToken.expiresAtMs > nowMs + 60_000) return cachedToken.token;

  const nowSec = Math.floor(nowMs / 1000);
  const headerB64 = stringToBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimB64 = stringToBase64Url(
    JSON.stringify({
      iss: clientEmail,
      sub: clientEmail,
      aud: GOOGLE_OAUTH_TOKEN_URL,
      scope,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signingBytes = new TextEncoder().encode(`${headerB64}.${claimB64}`);
  const signatureBuffer = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, signingBytes);
  const jwt = `${headerB64}.${claimB64}.${uint8ArrayToBase64Url(new Uint8Array(signatureBuffer))}`;

  const tokenRes = await fetchImpl(GOOGLE_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`فشل الحصول على تصريح الوصول لخدمة Firestore (${tokenRes.status})`);
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) {
    throw new Error('استجابة Google OAuth لم تتضمن access_token');
  }

  const expiresInSec = Number(tokenData.expires_in ?? 3600);
  serviceAccountTokenCache.set(cacheKey, {
    token: tokenData.access_token,
    expiresAtMs: nowMs + expiresInSec * 1000,
  });
  return tokenData.access_token;
}

export interface ILessonScoreStore {
  getDocument<T = Record<string, unknown>>(
    documentPath: string
  ): Promise<{ exists: false } | { exists: true; data: T; updateTime?: string }>;
  queryCollection<T = Record<string, unknown>>(
    collectionId: string,
    filters: StructuredFilter[]
  ): Promise<Array<{ data: T; updateTime?: string; id: string }>>;
  commit(writes: FirestoreWriteOperation[]): Promise<void>;
}

export async function createServerFirestoreStore(params: {
  callerIdToken: string;
  requireServiceAccount?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<ILessonScoreStore> {
  const projectId = getFirebaseProjectId();
  const fetchImpl = params.fetchImpl ?? fetch;
  const adminToken = await getServiceAccountAccessToken(fetchImpl).catch(() => null);
  if (params.requireServiceAccount && !adminToken) {
    throw new FirebaseAuthError(
      503,
      'إعدادات حساب الخدمة (FIREBASE_ADMIN) غير متوفرة على الخادم',
      'SERVICE_ACCOUNT_UNAVAILABLE'
    );
  }
  const accessToken = adminToken || params.callerIdToken;

  if (!projectId || !accessToken) {
    throw new FirebaseAuthError(
      503,
      'إعدادات Cloud Firestore على الخادم غير مكتملة لمشروع yalla-center'
    );
  }

  return new FirestoreRestClient({
    projectId,
    accessToken,
    fetchImpl,
  });
}

export interface VerifiedAppCheckToken {
  appId: string;
  projectNumber?: string;
}

let appCheckJwksCache: JwksCacheEntry | null = null;

async function fetchAppCheckJwks(
  fetchImpl: typeof fetch,
  forceRefresh = false
): Promise<JsonWebKeyWithKid[]> {
  const nowMs = Date.now();
  if (!forceRefresh && appCheckJwksCache && appCheckJwksCache.expiresAtMs > nowMs) {
    return appCheckJwksCache.keys;
  }

  const res = await fetchImpl(FIREBASE_APPCHECK_JWKS_URL, { cache: 'no-store' });
  if (!res.ok) {
    throw new FirebaseAuthError(503, 'تعذّر جلب مفاتيح التحقق من Firebase App Check');
  }
  const data = (await res.json()) as { keys?: JsonWebKeyWithKid[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  if (keys.length === 0) {
    throw new FirebaseAuthError(503, 'مفاتيح Firebase App Check غير متاحة حالياً');
  }
  appCheckJwksCache = { keys, expiresAtMs: nowMs + 3600_000 };
  return keys;
}

export async function verifyFirebaseAppCheckToken(
  appCheckToken: string | null | undefined,
  options: { projectNumber?: string; nowSec?: number; fetchImpl?: typeof fetch } = {}
): Promise<VerifiedAppCheckToken> {
  if (!appCheckToken || typeof appCheckToken !== 'string') {
    throw new FirebaseAuthError(401, 'رمز التحقق Firebase App Check مفقود');
  }
  const parts = appCheckToken.split('.');
  if (parts.length !== 3) {
    throw new FirebaseAuthError(401, 'صيغة رمز App Check غير صالحة');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
    payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  } catch {
    throw new FirebaseAuthError(401, 'تعذّر فك ترميز رمز App Check');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new FirebaseAuthError(401, 'خوارزمية توقيع App Check غير معتمدة');
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new FirebaseAuthError(401, 'انتهت صلاحية رمز App Check');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new FirebaseAuthError(401, 'معرّف تطبيق App Check مفقود');
  }
  const expectedProjectNumber = options.projectNumber || process.env.FIREBASE_PROJECT_NUMBER?.trim() || '876735697299';
  const expectedIss = `https://firebaseappcheck.googleapis.com/${expectedProjectNumber}`;
  if (payload.iss !== expectedIss) {
    throw new FirebaseAuthError(401, 'مصدر رمز App Check غير موثوق');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  let keys = await fetchAppCheckJwks(fetchImpl, false);
  let jwk = keys.find((item) => item.kid === header.kid);
  if (!jwk) {
    keys = await fetchAppCheckJwks(fetchImpl, true);
    jwk = keys.find((item) => item.kid === header.kid);
  }
  if (!jwk) {
    throw new FirebaseAuthError(401, 'مفتاح التحقق لرمز App Check غير معروف');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const sigBytes = base64UrlToUint8Array(signatureB64);
  const sigCopy = new Uint8Array(sigBytes.length);
  sigCopy.set(sigBytes);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigCopy.buffer, signingInput);
  if (!valid) {
    throw new FirebaseAuthError(401, 'توقيع رمز App Check غير صحيح');
  }

  return { appId: payload.sub, projectNumber: expectedProjectNumber };
}

export { FirestoreHttpError };

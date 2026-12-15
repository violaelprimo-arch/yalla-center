import { NextRequest, NextResponse } from 'next/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  createServerFirestoreStore,
  hasPlatformOwnerClaim,
  verifyFirebaseIdToken,
  type StaffMembershipRecord,
} from '@/lib/firebase/server';
import { getArabicAuthErrorMessage } from '@/lib/firebase/errors';
import { DEFAULT_FIREBASE_WEB_CONFIG } from '@/lib/firebase/client';
import {
  lookupSystemUsernameRecord,
  resolveUsernameCandidateEmails,
} from '@/lib/auth/username-resolution';
import { resolvePortalRouteForRole } from '@/lib/auth/portal-routing';

export const dynamic = 'force-dynamic';

function reply(body: object, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

// In-memory sliding rate limiter per IP/identifier
interface RateLimitBucket {
  count: number;
  resetAtMs: number;
}
const rateLimitMap = new Map<string, RateLimitBucket>();

function checkRateLimit(
  key: string,
  maxAttempts = 5,
  windowMs = 60_000
): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const bucket = rateLimitMap.get(key);

  if (!bucket || bucket.resetAtMs <= now) {
    rateLimitMap.set(key, { count: 1, resetAtMs: now + windowMs });
    return { allowed: true };
  }

  if (bucket.count >= maxAttempts) {
    const retryAfterSec = Math.ceil((bucket.resetAtMs - now) / 1000);
    return { allowed: false, retryAfterSec };
  }

  bucket.count += 1;
  return { allowed: true };
}

function clearRateLimit(key: string): void {
  rateLimitMap.delete(key);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return reply({ error: 'بيانات الطلب غير صالحة' }, 400);
    }

    const { identifier, password, idToken: googleIdToken, sharedDevice } = body as {
      identifier?: string;
      password?: string;
      idToken?: string;
      sharedDevice?: boolean;
    };

    const dal = getDataProvider();
    const allTenants = await dal.getTenants();

    let uid: string;
    let authenticatedEmail: string;
    let displayName: string | undefined;
    let idToken: string;
    let rawClaims: Record<string, unknown> | undefined;
    let mappedTenantSlug: string | null = null;
    let enteredUsername: string | null = null;

    if (googleIdToken && typeof googleIdToken === 'string') {
      // Exchange verified Google Sign-In ID token for server session cookie
      const verified = await verifyFirebaseIdToken(googleIdToken);
      uid = verified.uid;
      authenticatedEmail = verified.email || '';
      displayName = verified.name;
      idToken = googleIdToken;
      rawClaims = verified.rawClaims;
    } else {
      if (!identifier || typeof identifier !== 'string' || !password || typeof password !== 'string') {
        return reply({ error: 'يرجى إدخال اسم المستخدم أو البريد الإلكتروني وكلمة المرور' }, 400);
      }

      const trimmedIdentifier = identifier.trim();
      if (!trimmedIdentifier || !password) {
        return reply({ error: 'يرجى إدخال اسم المستخدم أو البريد الإلكتروني وكلمة المرور' }, 400);
      }

      // Rate Limiting
      const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown-ip';
      const rateLimitKey = `${ip}:${trimmedIdentifier.toLowerCase()}`;
      const rateCheck = checkRateLimit(rateLimitKey);
      if (!rateCheck.allowed) {
        return reply(
          { error: 'تم تجاوز الحد المسموح من محاولات تسجيل الدخول. يرجى الانتظار قليلاً والمحاولة لاحقاً.' },
          429,
          { 'Retry-After': String(rateCheck.retryAfterSec || 60) }
        );
      }

      if (!trimmedIdentifier.includes('@')) {
        enteredUsername = trimmedIdentifier.toLowerCase();
      }
      const resolved = await resolveUsernameCandidateEmails({
        identifier: trimmedIdentifier,
        tenants: allTenants,
        lookupSystemUsername: lookupSystemUsernameRecord,
      });
      mappedTenantSlug = resolved.mappedTenantSlug;

      if (resolved.candidates.length === 0) {
        return reply({ error: 'تعذّر تحديد المركز لهذا الحساب. سجّل الدخول بالبريد الإلكتروني.' }, 400);
      }

      const apiKey =
        process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ||
        process.env.FIREBASE_API_KEY?.trim() ||
        DEFAULT_FIREBASE_WEB_CONFIG.apiKey;

      const signInWithEmail = async (loginTargetEmail: string) => {
        const authUrl = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`;
        const authRes = await fetch(authUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: loginTargetEmail,
            password,
            returnSecureToken: true,
          }),
        });
        const authData = (await authRes.json()) as {
          idToken?: string;
          localId?: string;
          email?: string;
          displayName?: string;
          error?: { message?: string };
        };
        return { authRes, authData };
      };

      let targetEmail = resolved.candidates[0];
      let authRes!: Response;
      let authData: {
        idToken?: string;
        localId?: string;
        email?: string;
        displayName?: string;
        error?: { message?: string };
      } = {};

      for (const candidateEmail of resolved.candidates) {
        targetEmail = candidateEmail;
        const attempt = await signInWithEmail(candidateEmail);
        authRes = attempt.authRes;
        authData = attempt.authData;
        if (authRes.ok && authData.idToken && authData.localId) {
          break;
        }
        const errCode = authData.error?.message || '';
        if (
          errCode.includes('TOO_MANY_ATTEMPTS') ||
          (!errCode.includes('INVALID_LOGIN_CREDENTIALS') && !errCode.includes('EMAIL_NOT_FOUND'))
        ) {
          break;
        }
      }

      if (!authRes.ok || !authData.idToken || !authData.localId) {
        const rawCode = authData.error?.message || 'INVALID_LOGIN_CREDENTIALS';
        const arabicMessage = getArabicAuthErrorMessage(rawCode, 'اسم المستخدم أو كلمة المرور غير صحيحة');
        const httpStatus = rawCode.includes('TOO_MANY_ATTEMPTS') ? 429 : 401;
        return reply({ error: arabicMessage }, httpStatus);
      }

      clearRateLimit(rateLimitKey);

      uid = authData.localId;
      authenticatedEmail = authData.email || targetEmail;
      displayName = authData.displayName;
      idToken = authData.idToken;
      const verified = await verifyFirebaseIdToken(idToken).catch(() => null);
      rawClaims = verified?.rawClaims;
    }

    // Read verified staff membership strictly from Firestore (NEVER auto-provision or trust email prefix!)
    let membership: StaffMembershipRecord | null = null;
    let store: Awaited<ReturnType<typeof createServerFirestoreStore>> | null = null;
    try {
      store = await createServerFirestoreStore({ callerIdToken: idToken, requireServiceAccount: false });
      const doc = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${uid}`);
      if (doc.exists && doc.data?.isActive) {
        membership = doc.data;
      }
    } catch {
      membership = null;
    }

    const isOwnerClaim = hasPlatformOwnerClaim(rawClaims);
    const role = isOwnerClaim ? 'PLATFORM_OWNER' : membership?.role || 'STUDENT';

    let activeTenant = null;
    if (membership?.tenantId) {
      activeTenant = allTenants.find((t) => t.id === membership?.tenantId) || null;
    } else if (mappedTenantSlug) {
      activeTenant = allTenants.find((t) => t.slug === mappedTenantSlug) || null;
    } else if (role === 'PLATFORM_OWNER') {
      activeTenant = allTenants[0] || null;
    }

    if (role !== 'PLATFORM_OWNER' && !membership) {
      return reply(
        { error: 'هذا الحساب غير مفعل في صلاحيات أي مركز تعليمي. تواصل مع إدارة السنتر.' },
        403
      );
    }

    if (role !== 'PLATFORM_OWNER' && activeTenant && activeTenant.isActive === false) {
      return reply(
        { error: 'تم إيقاف حساب السنتر التابع له هذا المستخدم. تواصل مع إدارة المنصة.' },
        403
      );
    }

    // Hydrate user profile metadata (phone, studentCode, username, fullName) safely
    let userProfile: {
      username?: string;
      fullName?: string;
      phone?: string;
      studentCode?: string;
      studentId?: string;
    } | null = null;
    if (store) {
      const activeStore = store;
      const [userDoc, teacherDoc] = await Promise.all([
        activeStore
          .getDocument<{
            username?: string;
            fullName?: string;
            phone?: string;
            studentCode?: string;
            studentId?: string;
          }>(`users/${uid}`)
          .catch(() => ({ exists: false as const })),
        enteredUsername && membership?.tenantId && membership?.teacherId
          ? activeStore
              .getDocument<{ login?: { mode?: string; username?: string } }>(
                `teacher_profiles/${membership.tenantId}~${membership.teacherId}`
              )
              .catch(() => ({ exists: false as const }))
          : Promise.resolve({ exists: false as const }),
      ]);

      if (userDoc.exists && userDoc.data) {
        userProfile = userDoc.data;
      }

      // Enforce retired-username invalidation when logging in with a bare username
      if (enteredUsername) {
        const recordedUsername =
          (teacherDoc.exists && teacherDoc.data?.login?.mode === 'username'
            ? teacherDoc.data.login.username
            : undefined) || userProfile?.username;

        if (recordedUsername && recordedUsername.trim().toLowerCase() !== enteredUsername) {
          return reply({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' }, 401);
        }
      }

      // Student fallback lookup in center_students if phone/studentCode missing from users/{uid}
      if (role === 'STUDENT' && activeTenant?.id && (!userProfile?.phone || !userProfile?.studentCode)) {
        const linkedStudentId = membership?.studentId || userProfile?.studentId;
        if (linkedStudentId) {
          const stDoc = await activeStore
            .getDocument<{ phone?: string; studentCode?: string; fullName?: string }>(
              `center_students/${activeTenant.id}~${linkedStudentId}`
            )
            .catch(() => ({ exists: false as const }));
          if (stDoc.exists && stDoc.data) {
            userProfile = {
              ...userProfile,
              phone: userProfile?.phone || stDoc.data.phone,
              studentCode: userProfile?.studentCode || stDoc.data.studentCode,
              fullName: userProfile?.fullName || stDoc.data.fullName,
            };
          }
        } else {
          const stMatches = await activeStore
            .queryCollection<{ phone?: string; studentCode?: string; fullName?: string }>('center_students', [
              { fieldPath: 'tenantId', op: 'EQUAL', value: activeTenant.id },
              { fieldPath: 'studentUid', op: 'EQUAL', value: uid },
            ])
            .catch(() => []);
          const firstMatch = stMatches[0]?.data;
          if (firstMatch) {
            userProfile = {
              ...userProfile,
              phone: userProfile?.phone || firstMatch.phone,
              studentCode: userProfile?.studentCode || firstMatch.studentCode,
              fullName: userProfile?.fullName || firstMatch.fullName,
            };
          }
        }
      }
    }

    const tenantSlug = activeTenant?.slug || '';
    if (role !== 'PLATFORM_OWNER' && !tenantSlug) {
      return reply({ error: 'الحساب غير مرتبط بمركز تعليمي نشط' }, 403);
    }

    const defaultRedirectUrl = resolvePortalRouteForRole(role, tenantSlug);

    const isProd = process.env.NODE_ENV === 'production';
    const cookieMaxAge = 86400 * 30;
    const isSharedDevice = sharedDevice === true;
    const maxAgeAttr = isSharedDevice ? '' : `; Max-Age=${cookieMaxAge}`;
    const secureAttr = isProd ? '; Secure' : '';

    // Store ONLY the cryptographically verified Firebase ID token in an HttpOnly cookie.
    // Never rely on client-editable yc_role / yc_tenant / yc_user_id cookies for authorization.
    const cookieHeaders = [
      `yc_token=${idToken}; Path=/${maxAgeAttr}; HttpOnly; SameSite=Lax${secureAttr}`,
      `yc_role=; Path=/; Max-Age=0; SameSite=Lax`,
      `yc_tenant=; Path=/; Max-Age=0; SameSite=Lax`,
      `yc_user_id=; Path=/; Max-Age=0; SameSite=Lax`,
    ];

    const response = NextResponse.json(
      {
        authenticated: true,
        idToken,
        user: {
          uid,
          email: authenticatedEmail,
          displayName:
            userProfile?.fullName ||
            displayName ||
            membership?.displayName ||
            authenticatedEmail.split('@')[0],
          role,
          tenantId: membership?.tenantId || activeTenant?.id || undefined,
          tenantSlug: tenantSlug || undefined,
          username: userProfile?.username || undefined,
          phone: userProfile?.phone || undefined,
          studentCode: userProfile?.studentCode || undefined,
        },
        tenant: activeTenant
          ? {
              id: activeTenant.id,
              slug: activeTenant.slug,
              nameAr: activeTenant.nameAr,
            }
          : null,
        defaultRedirectUrl,
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }
    );

    cookieHeaders.forEach((c) => {
      response.headers.append('Set-Cookie', c);
    });

    return response;
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'تعذّر إتمام تسجيل الدخول';
    return reply({ error: msg }, 500);
  }
}

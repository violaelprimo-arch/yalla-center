/**
 * Yalla Center - Tenant Resolution & Cryptographically Verified Route Guarding Middleware
 * Path: middleware.ts
 */

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyTotpVerifiedCookie } from '@/lib/auth/totp-cookie';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  hasPlatformOwnerClaim,
  verifyFirebaseIdToken,
  type StaffMembershipRecord,
} from '@/lib/firebase/server';
import { getDataProvider } from '@/lib/dal/factory';
import {
  isPathAllowedForRole,
  resolvePortalRouteForRole,
} from '@/lib/auth/portal-routing';
import { applySecurityHeaders } from '@/lib/security/headers';

interface CachedMiddlewareAuth {
  uid: string;
  verifiedRole: string;
  membershipTenantId: string | null;
  requestedTenantValid: boolean;
  expiresAtMs: number;
}

const MW_AUTH_CACHE_MAX = 400;
const MW_AUTH_CACHE_TTL_MS = 25_000;
const middlewareAuthCache = new Map<string, CachedMiddlewareAuth>();

function readMiddlewareAuthCache(key: string): CachedMiddlewareAuth | null {
  if (process.env.NODE_ENV === 'test') return null;
  const entry = middlewareAuthCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAtMs) {
    middlewareAuthCache.delete(key);
    return null;
  }
  return entry;
}

function writeMiddlewareAuthCache(key: string, entry: CachedMiddlewareAuth): void {
  if (process.env.NODE_ENV === 'test') return;
  if (middlewareAuthCache.size >= MW_AUTH_CACHE_MAX) {
    const oldestKey = middlewareAuthCache.keys().next().value;
    if (oldestKey) middlewareAuthCache.delete(oldestKey);
  }
  middlewareAuthCache.set(key, entry);
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/brand') ||
    pathname.startsWith('/favicon.ico') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/auth/refresh') ||
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/version') ||
    pathname.startsWith('/api/security/csp-report')
  ) {
    return applySecurityHeaders(NextResponse.next(), pathname);
  }

  const isTestEnv = process.env.NODE_ENV === 'test';
  const requestHeaders = new Headers(request.headers);

  // Always strip client-spoofed authorization headers in non-test environments
  if (!isTestEnv) {
    requestHeaders.delete('x-user-id');
    requestHeaders.delete('x-user-role');
    requestHeaders.delete('x-tenant-slug');
  }

  if (isTestEnv) {
    const userRole =
      request.cookies.get('yc_role')?.value ||
      request.headers.get('x-user-role') ||
      'CENTER_ADMIN';
    const userTenantSlug =
      request.cookies.get('yc_tenant')?.value ||
      request.headers.get('x-tenant-slug') ||
      'al-maher';
    const userId =
      request.cookies.get('yc_user_id')?.value ||
      request.headers.get('x-user-id') ||
      'user-admin-maher';

    const hasExplicitTenantConstraint =
      request.headers.has('x-tenant-slug') || request.cookies.has('yc_tenant');

    // 1. Check cross-tenant boundary BEFORE role-portal redirect so foreign-tenant requests always return 403
    if (pathname.startsWith('/center/') || pathname.startsWith('/teacher/')) {
      const segments = pathname.split('/').filter(Boolean);
      const requestedCenterSlug = segments[1];
      if (
        requestedCenterSlug &&
        hasExplicitTenantConstraint &&
        userRole !== 'PLATFORM_OWNER' &&
        userTenantSlug !== requestedCenterSlug
      ) {
        return applySecurityHeaders(
          new NextResponse(
            JSON.stringify({
              error: 'FORBIDDEN',
              status: 403,
              message: 'Cross-tenant access rejected: غير مصرح لك بالدخول إلى بيانات هذا السنتر',
            }),
            { status: 403, headers: { 'content-type': 'application/json' } }
          ),
          pathname
        );
      }
    }

    // 2. Apply page-route RBAC only to non-/api/ paths
    const isGuardedPage =
      !pathname.startsWith('/api/') &&
      (pathname === '/owner' ||
        pathname.startsWith('/owner/') ||
        pathname.startsWith('/center/') ||
        pathname === '/teacher' ||
        pathname.startsWith('/teacher/'));

    if (isGuardedPage && !pathname.includes('/exams/run') && !pathname.includes('/exams/runner') && !pathname.includes('/exams/printable')) {
      const effectiveSlug = hasExplicitTenantConstraint ? userTenantSlug : undefined;
      if (!isPathAllowedForRole(pathname, userRole, effectiveSlug)) {
        const redirectUrl = request.nextUrl.clone();
        redirectUrl.pathname = resolvePortalRouteForRole(userRole, userTenantSlug || 'al-maher');
        return applySecurityHeaders(NextResponse.redirect(redirectUrl), pathname);
      }
    }

    requestHeaders.set('x-user-id', userId);
    requestHeaders.set('x-user-role', userRole);
    requestHeaders.set(
      'x-tenant-slug',
      pathname.startsWith('/center/') ? pathname.split('/').filter(Boolean)[1] || userTenantSlug : userTenantSlug
    );
    return applySecurityHeaders(NextResponse.next({ request: { headers: requestHeaders } }), pathname);
  }

  // Production / Staging: NEVER trust client-editable yc_role / yc_tenant / yc_user_id cookies.
  // Verify cryptographic Firebase ID token from HttpOnly yc_token cookie or Bearer header.
  const isOwnerRoute = pathname === '/owner' || pathname.startsWith('/owner/');
  const isCenterRoute = pathname.startsWith('/center/');
  const isTeacherRoute = pathname === '/teacher' || pathname.startsWith('/teacher/');
  const isPublicPortal =
    pathname.includes('/exams/run') ||
    pathname.includes('/exams/runner') ||
    pathname.includes('/exams/printable');

  if (!isOwnerRoute && !isTeacherRoute && (!isCenterRoute || isPublicPortal)) {
    return applySecurityHeaders(NextResponse.next({ request: { headers: requestHeaders } }), pathname);
  }

  const rawToken =
    extractBearerToken(request.headers.get('authorization')) ||
    request.cookies.get('yc_token')?.value ||
    '';

  const fullRedirectTarget = `${pathname}${request.nextUrl.search}`;

  if (!rawToken) {
    if (pathname.startsWith('/api/')) {
      return applySecurityHeaders(
        new NextResponse(
          JSON.stringify({
            error: 'UNAUTHORIZED',
            status: 401,
            message: 'يلزم تسجيل الدخول للمتابعة',
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        ),
        pathname
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('redirect', fullRedirectTarget);
    return applySecurityHeaders(NextResponse.redirect(loginUrl), pathname);
  }

  try {
    const verified = await verifyFirebaseIdToken(rawToken);
    const segments = pathname.split('/').filter(Boolean);
    const requestedCenterSlug = (isCenterRoute || isTeacherRoute) && !isPublicPortal ? segments[1] || '' : '';
    const cacheKey = `${rawToken}:${requestedCenterSlug}`;
    const cached = readMiddlewareAuthCache(cacheKey);

    if (cached && cached.uid === verified.uid) {
      if (requestedCenterSlug && !cached.requestedTenantValid && cached.verifiedRole !== 'PLATFORM_OWNER') {
        return applySecurityHeaders(
          new NextResponse(
            JSON.stringify({
              error: 'FORBIDDEN',
              status: 403,
              message: 'Cross-tenant access rejected: غير مصرح لك بالدخول إلى بيانات هذا السنتر',
            }),
            { status: 403, headers: { 'content-type': 'application/json' } }
          ),
          pathname
        );
      }
      if (
        (isOwnerRoute && cached.verifiedRole !== 'PLATFORM_OWNER') ||
        (!pathname.startsWith('/api/') && !isPathAllowedForRole(pathname, cached.verifiedRole))
      ) {
        // Fall through to full check for redirect target slug
      } else {
        requestHeaders.set('x-user-id', cached.uid);
        requestHeaders.set('x-user-role', cached.verifiedRole);
        return applySecurityHeaders(NextResponse.next({ request: { headers: requestHeaders } }), pathname);
      }
    }

    const store = await createServerFirestoreStore({ callerIdToken: rawToken });

    let membership: StaffMembershipRecord | null = null;
    try {
      const fetched = await store.getDocument<StaffMembershipRecord>(`staff_memberships/${verified.uid}`);
      if (fetched.exists && fetched.data?.isActive) {
        membership = fetched.data;
      }
    } catch {
      membership = null;
    }

    const isOwner = hasPlatformOwnerClaim(verified.rawClaims) || membership?.role === 'PLATFORM_OWNER';
    const verifiedRole = isOwner ? 'PLATFORM_OWNER' : membership?.role || '';

    if (!verifiedRole) {
      if (pathname.startsWith('/api/')) {
        return applySecurityHeaders(
          new NextResponse(
            JSON.stringify({
              error: 'UNAUTHORIZED',
              status: 401,
              message: 'تعذّر التحقق من صلاحيات الحساب النشط',
            }),
            { status: 401, headers: { 'content-type': 'application/json' } }
          ),
          pathname
        );
      }
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/login';
      loginUrl.searchParams.set('redirect', fullRedirectTarget);
      return applySecurityHeaders(NextResponse.redirect(loginUrl), pathname);
    }

    // 1. Cross-tenant boundary check BEFORE role-portal redirect
    let requestedTenantValid = true;
    if ((isCenterRoute || isTeacherRoute) && !isPublicPortal && !isOwner && requestedCenterSlug) {
      const dal = getDataProvider(rawToken);
      const requestedTenant = await dal.getTenantBySlug(requestedCenterSlug).catch(() => null);
      if (!requestedTenant || membership?.tenantId !== requestedTenant.id) {
        requestedTenantValid = false;
        return applySecurityHeaders(
          new NextResponse(
            JSON.stringify({
              error: 'FORBIDDEN',
              status: 403,
              message: 'Cross-tenant access rejected: غير مصرح لك بالدخول إلى بيانات هذا السنتر',
            }),
            { status: 403, headers: { 'content-type': 'application/json' } }
          ),
          pathname
        );
      }
    }

    // 2. Page-route RBAC check (non-/api/ only)
    if (!pathname.startsWith('/api/') && !isPathAllowedForRole(pathname, verifiedRole)) {
      const dal = getDataProvider(rawToken);
      const memberTenant = membership?.tenantId ? await dal.getTenantById(membership.tenantId).catch(() => null) : null;
      const slug = memberTenant?.slug || '';
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = resolvePortalRouteForRole(verifiedRole, slug);
      return applySecurityHeaders(NextResponse.redirect(redirectUrl), pathname);
    }

    const tokenExpSec =
      typeof verified.rawClaims?.exp === 'number' ? verified.rawClaims.exp : Math.floor(Date.now() / 1000) + 3600;
    writeMiddlewareAuthCache(cacheKey, {
      uid: verified.uid,
      verifiedRole,
      membershipTenantId: membership?.tenantId ?? null,
      requestedTenantValid,
      expiresAtMs: Math.min(Date.now() + MW_AUTH_CACHE_TTL_MS, tokenExpSec * 1000),
    });

    if (
      !pathname.startsWith('/api/') &&
      ['PLATFORM_OWNER', 'CENTER_ADMIN', 'ACCOUNTANT'].includes(verifiedRole) &&
      request.cookies.get('yc_2fa_required')?.value === '1'
    ) {
      const hasValid2fa = await verifyTotpVerifiedCookie(
        request.cookies.get('yc_2fa')?.value,
        verified.uid
      );
      if (!hasValid2fa) {
        const twoFaUrl = request.nextUrl.clone();
        twoFaUrl.pathname = '/auth/2fa';
        twoFaUrl.search = '';
        twoFaUrl.searchParams.set('next', fullRedirectTarget);
        return applySecurityHeaders(NextResponse.redirect(twoFaUrl), pathname);
      }
    }

    requestHeaders.set('x-user-id', verified.uid);
    requestHeaders.set('x-user-role', verifiedRole);
    return applySecurityHeaders(NextResponse.next({ request: { headers: requestHeaders } }), pathname);
  } catch (err) {
    if (
      err instanceof FirebaseAuthError &&
      err.code === 'TOKEN_EXPIRED' &&
      !pathname.startsWith('/api/') &&
      request.method === 'GET'
    ) {
      try {
        await verifyFirebaseIdToken(rawToken, { allowExpiredGraceSeconds: 86400 * 30 });
        const refreshUrl = request.nextUrl.clone();
        refreshUrl.pathname = '/auth/refresh';
        refreshUrl.search = '';
        refreshUrl.searchParams.set('next', fullRedirectTarget);
        return applySecurityHeaders(NextResponse.redirect(refreshUrl), pathname);
      } catch {
        // Fall back to login if expired beyond grace window or signature invalid
      }
    }
    if (pathname.startsWith('/api/')) {
      return applySecurityHeaders(
        new NextResponse(
          JSON.stringify({
            error: err instanceof FirebaseAuthError ? err.code : 'UNAUTHORIZED',
            status: 401,
            message: err instanceof Error ? err.message : 'انتهت صلاحية الجلسة',
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        ),
        pathname
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('redirect', fullRedirectTarget);
    return applySecurityHeaders(NextResponse.redirect(loginUrl), pathname);
  }
}

export const config = {
  matcher: [
    '/',
    '/login',
    '/login/:path*',
    '/auth/refresh',
    '/motion-lab',
    '/owner',
    '/owner/:path*',
    '/center/:path*',
    '/teacher',
    '/teacher/:path*',
    '/api/:path*',
  ],
};

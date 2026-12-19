/**
 * Yalla Center - Tenant Resolution & Cryptographically Verified Route Guarding Middleware
 * Path: middleware.ts
 */

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  hasPlatformOwnerClaim,
  verifyFirebaseIdToken,
  type StaffMembershipRecord,
} from '@/lib/firebase/server';
import { getDataProvider } from '@/lib/dal/factory';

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

function isRoleAllowedForPath(pathname: string, role: string): boolean {
  if (role === 'PLATFORM_OWNER') return true;

  if (pathname.startsWith('/owner')) {
    return false;
  }

  if (pathname.startsWith('/teacher/')) {
    return role === 'TEACHER';
  }

  if (pathname.startsWith('/center/')) {
    const section = pathname.split('/')[3];
    if (role === 'STUDENT') return section === 'student-portal' || /^\/center\/[^/]+\/exams\/[^/]+\/run\/?$/.test(pathname);
    if (role === 'PARENT') return section === 'parent-portal';
    if (section === 'videos') return role === 'TEACHER' || role === 'CENTER_ADMIN';
  }

  // Finance is strictly for Center Admin, Branch Manager, and Accountant
  if (/\/center\/[^/]+\/finance(\/.*)?$/.test(pathname)) {
    return ['CENTER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT'].includes(role);
  }

  // Teachers management is strictly for Center Admin
  if (/\/center\/[^/]+\/teachers(\/.*)?$/.test(pathname)) {
    return ['CENTER_ADMIN'].includes(role);
  }

  // Master data management (stages, subjects, branches)
  if (
    /\/center\/[^/]+\/stages(\/.*)?$/.test(pathname) ||
    /\/center\/[^/]+\/subjects(\/.*)?$/.test(pathname) ||
    /\/center\/[^/]+\/branches-list(\/.*)?$/.test(pathname)
  ) {
    return ['CENTER_ADMIN', 'BRANCH_MANAGER'].includes(role);
  }

  // Reception
  if (/\/center\/[^/]+\/reception(\/.*)?$/.test(pathname)) {
    return ['CENTER_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST'].includes(role);
  }

  // Students management
  if (/\/center\/[^/]+\/students(\/.*)?$/.test(pathname)) {
    return ['CENTER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST'].includes(role);
  }

  return true;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Without a tenant slug, let login resolve the user's destination.
  if (pathname === '/center' || pathname === '/center/') {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/brand') ||
    pathname.startsWith('/favicon.ico') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/auth/refresh') ||
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/version')
  ) {
    return NextResponse.next();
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

    if (pathname.startsWith('/owner') && userRole !== 'PLATFORM_OWNER') {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = `/center/${userTenantSlug || 'al-maher'}`;
      return NextResponse.redirect(redirectUrl);
    }

    if (pathname.startsWith('/center/')) {
      const segments = pathname.split('/').filter(Boolean);
      const requestedCenterSlug = segments[1];
      const hasExplicitTenantConstraint =
        request.headers.has('x-tenant-slug') || request.cookies.has('yc_tenant');
      if (
        requestedCenterSlug &&
        hasExplicitTenantConstraint &&
        userRole !== 'PLATFORM_OWNER' &&
        userTenantSlug !== requestedCenterSlug
      ) {
        return new NextResponse(
          JSON.stringify({
            error: 'FORBIDDEN',
            status: 403,
            message: 'Cross-tenant access rejected: غير مصرح لك بالدخول إلى بيانات هذا السنتر',
          }),
          { status: 403, headers: { 'content-type': 'application/json' } }
        );
      }
    }

    if (!isRoleAllowedForPath(pathname, userRole)) {
      if (pathname.startsWith('/api/')) {
        return new NextResponse(
          JSON.stringify({
            error: 'FORBIDDEN',
            status: 403,
            message: 'غير مصرح لك بالوصول إلى هذا المورد',
          }),
          { status: 403, headers: { 'content-type': 'application/json' } }
        );
      }
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = userRole === 'PARENT' ? `/center/${userTenantSlug}/parent-portal` : userRole === 'STUDENT'
        ? `/center/${userTenantSlug || 'al-maher'}/student-portal`
        : `/center/${userTenantSlug || 'al-maher'}`;
      return NextResponse.redirect(redirectUrl);
    }

    requestHeaders.set('x-user-id', userId);
    requestHeaders.set('x-user-role', userRole);
    requestHeaders.set(
      'x-tenant-slug',
      pathname.startsWith('/center/') ? pathname.split('/').filter(Boolean)[1] || userTenantSlug : userTenantSlug
    );
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  // Production / Staging: NEVER trust client-editable yc_role / yc_tenant / yc_user_id cookies.
  // Verify cryptographic Firebase ID token from HttpOnly yc_token cookie or Bearer header.
  const isOwnerRoute = pathname.startsWith('/owner');
  const isCenterRoute = pathname.startsWith('/center/');
  const isTeacherRoute = pathname.startsWith('/teacher/');
  const isPublicPortal =
    pathname.includes('/exams/run') ||
    pathname.includes('/exams/runner') ||
    pathname.includes('/exams/printable');

  if (!isOwnerRoute && !isTeacherRoute && (!isCenterRoute || isPublicPortal)) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const rawToken =
    extractBearerToken(request.headers.get('authorization')) ||
    request.cookies.get('yc_token')?.value ||
    '';

  const fullRedirectTarget = `${pathname}${request.nextUrl.search}`;

  if (!rawToken) {
    if (pathname.startsWith('/api/')) {
      return new NextResponse(
        JSON.stringify({
          error: 'UNAUTHORIZED',
          status: 401,
          message: 'يلزم تسجيل الدخول للمتابعة',
        }),
        { status: 401, headers: { 'content-type': 'application/json' } }
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('redirect', fullRedirectTarget);
    return NextResponse.redirect(loginUrl);
  }

  try {
    const verified = await verifyFirebaseIdToken(rawToken);
    const segments = pathname.split('/').filter(Boolean);
    const requestedCenterSlug = (isCenterRoute || isTeacherRoute) && !isPublicPortal ? segments[1] || '' : '';
    const cacheKey = `${rawToken}:${requestedCenterSlug}`;
    const cached = readMiddlewareAuthCache(cacheKey);

    if (cached && cached.uid === verified.uid) {
      if (isOwnerRoute && cached.verifiedRole !== 'PLATFORM_OWNER') {
        // Fall through to full check for redirect target slug
      } else if (!isRoleAllowedForPath(pathname, cached.verifiedRole)) {
        // Fall through to RBAC handler
      } else if (requestedCenterSlug && !cached.requestedTenantValid && cached.verifiedRole !== 'PLATFORM_OWNER') {
        return new NextResponse(
          JSON.stringify({
            error: 'FORBIDDEN',
            status: 403,
            message: 'Cross-tenant access rejected: غير مصرح لك بالدخول إلى بيانات هذا السنتر',
          }),
          { status: 403, headers: { 'content-type': 'application/json' } }
        );
      } else {
        requestHeaders.set('x-user-id', cached.uid);
        requestHeaders.set('x-user-role', cached.verifiedRole);
        return NextResponse.next({ request: { headers: requestHeaders } });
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
        return new NextResponse(
          JSON.stringify({
            error: 'UNAUTHORIZED',
            status: 401,
            message: 'تعذّر التحقق من صلاحيات الحساب النشط',
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        );
      }
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/login';
      loginUrl.searchParams.set('redirect', fullRedirectTarget);
      return NextResponse.redirect(loginUrl);
    }

    if (isOwnerRoute && verifiedRole !== 'PLATFORM_OWNER') {
      const dal = getDataProvider(rawToken);
      const memberTenant = membership?.tenantId ? await dal.getTenantById(membership.tenantId).catch(() => null) : null;
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = memberTenant?.slug ? `/center/${memberTenant.slug}` : '/login';
      return NextResponse.redirect(redirectUrl);
    }

    let requestedTenantValid = true;
    if ((isCenterRoute || isTeacherRoute) && !isPublicPortal && !isOwner && requestedCenterSlug) {
      const dal = getDataProvider(rawToken);
      const requestedTenant = await dal.getTenantBySlug(requestedCenterSlug).catch(() => null);
      if (!requestedTenant || membership?.tenantId !== requestedTenant.id) {
        requestedTenantValid = false;
        return new NextResponse(
          JSON.stringify({
            error: 'FORBIDDEN',
            status: 403,
            message: 'Cross-tenant access rejected: غير مصرح لك بالدخول إلى بيانات هذا السنتر',
          }),
          { status: 403, headers: { 'content-type': 'application/json' } }
        );
      }
    }

    if (!isRoleAllowedForPath(pathname, verifiedRole)) {
      if (pathname.startsWith('/api/')) {
        return new NextResponse(
          JSON.stringify({
            error: 'FORBIDDEN',
            status: 403,
            message: 'غير مصرح لك بالوصول إلى هذا المورد',
          }),
          { status: 403, headers: { 'content-type': 'application/json' } }
        );
      }
      const dal = getDataProvider(rawToken);
      const memberTenant = membership?.tenantId ? await dal.getTenantById(membership.tenantId).catch(() => null) : null;
      const slug = memberTenant?.slug || 'al-maher';
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = verifiedRole === 'PARENT' ? `/center/${slug}/parent-portal` : verifiedRole === 'STUDENT'
        ? `/center/${slug}/student-portal`
        : verifiedRole === 'TEACHER'
        ? `/teacher/${slug}`
        : `/center/${slug}`;
      return NextResponse.redirect(redirectUrl);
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

    requestHeaders.set('x-user-id', verified.uid);
    requestHeaders.set('x-user-role', verifiedRole);
    return NextResponse.next({ request: { headers: requestHeaders } });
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
        return NextResponse.redirect(refreshUrl);
      } catch {
        // Fall back to login if expired beyond grace window or signature invalid
      }
    }
    if (pathname.startsWith('/api/')) {
      return new NextResponse(
        JSON.stringify({
          error: err instanceof FirebaseAuthError ? err.code : 'UNAUTHORIZED',
          status: 401,
          message: err instanceof Error ? err.message : 'انتهت صلاحية الجلسة',
        }),
        { status: 401, headers: { 'content-type': 'application/json' } }
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('redirect', fullRedirectTarget);
    return NextResponse.redirect(loginUrl);
  }
}

export const config = {
  matcher: ['/owner/:path*', '/center/:path*', '/teacher/:path*', '/api/:path*'],
};

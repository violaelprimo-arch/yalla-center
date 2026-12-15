import type { UserRole } from '@/lib/dal/types';

export const ALL_USER_ROLES: readonly UserRole[] = [
  'PLATFORM_OWNER',
  'CENTER_ADMIN',
  'BRANCH_MANAGER',
  'ACCOUNTANT',
  'RECEPTIONIST',
  'TEACHER',
  'STUDENT',
  'PARENT',
] as const;

function normalizeRole(role: UserRole | string | null | undefined): UserRole | '' {
  const upper = String(role || '').trim().toUpperCase();
  return (ALL_USER_ROLES as readonly string[]).includes(upper) ? (upper as UserRole) : '';
}

function normalizeSlug(slug?: string | null): string {
  return String(slug || '').trim().toLowerCase();
}

export function stripPathname(rawPath: string): string {
  const withoutHash = rawPath.split('#')[0] || '';
  const withoutQuery = withoutHash.split('?')[0] || '';
  const collapsed = withoutQuery.replace(/\/+$/, '');
  return collapsed || '/';
}

/**
 * Resolves the canonical dedicated landing portal route for each of the 8 user roles.
 */
export function resolvePortalRouteForRole(
  role: UserRole | string,
  tenantSlug?: string | null
): string {
  const normalizedRole = normalizeRole(role);
  const slug = normalizeSlug(tenantSlug);

  if (normalizedRole === 'PLATFORM_OWNER') {
    return '/owner';
  }
  if (!slug) {
    return '/login';
  }

  switch (normalizedRole) {
    case 'CENTER_ADMIN':
      return `/center/${slug}`;
    case 'BRANCH_MANAGER':
      return `/center/${slug}/branch`;
    case 'ACCOUNTANT':
      return `/center/${slug}/accountant`;
    case 'RECEPTIONIST':
      return `/center/${slug}/reception`;
    case 'TEACHER':
      return `/teacher/${slug}`;
    case 'STUDENT':
      return `/center/${slug}/student-portal`;
    case 'PARENT':
      return `/center/${slug}/parent-portal`;
    default:
      return '/login';
  }
}

function matchesSubroute(subPath: string, prefix: string): boolean {
  return subPath === prefix || subPath.startsWith(`${prefix}/`);
}

/**
 * Enforces strict role + tenant + teacher-isolation rules across all portal pages.
 * Strictly isolates `/teacher*` and `/center/:slug/teacher*` to `TEACHER` only
 * (even `PLATFORM_OWNER`, `CENTER_ADMIN`, `STUDENT`, and `PARENT` are blocked).
 */
export function isPathAllowedForRole(
  pathname: string,
  role: UserRole | string,
  userTenantSlug?: string | null
): boolean {
  const normalizedRole = normalizeRole(role);
  if (!normalizedRole) return false;

  const cleanPath = stripPathname(pathname);
  const segments = cleanPath.split('/').filter(Boolean);
  const expectedSlug = normalizeSlug(userTenantSlug);

  // 1. Strict Teacher Portal Isolation FIRST (Teacher + Center Admin / Platform Owner preview only)
  const canAccessTeacherPortal =
    normalizedRole === 'TEACHER' ||
    normalizedRole === 'CENTER_ADMIN' ||
    normalizedRole === 'PLATFORM_OWNER';

  if (cleanPath === '/teacher' || cleanPath.startsWith('/teacher/')) {
    if (!canAccessTeacherPortal) return false;
    const requestedSlug = normalizeSlug(segments[1]);
    if (!requestedSlug) return false;
    if (normalizedRole !== 'PLATFORM_OWNER' && expectedSlug && requestedSlug !== expectedSlug) return false;
    return true;
  }

  if (/^\/center\/[^/]+\/teacher(\/.*)?$/.test(cleanPath)) {
    if (!canAccessTeacherPortal) return false;
    const requestedSlug = normalizeSlug(segments[1]);
    if (normalizedRole !== 'PLATFORM_OWNER' && expectedSlug && requestedSlug !== expectedSlug) return false;
    return true;
  }

  // 2. Owner Portal Isolation
  if (cleanPath === '/owner' || cleanPath.startsWith('/owner/')) {
    return normalizedRole === 'PLATFORM_OWNER';
  }

  // 3. Center Portal & Operational Subroutes
  if (cleanPath.startsWith('/center/')) {
    const requestedSlug = normalizeSlug(segments[1]);
    if (!requestedSlug) return false;

    // Cross-tenant check for non-platform owners
    if (expectedSlug && normalizedRole !== 'PLATFORM_OWNER' && requestedSlug !== expectedSlug) {
      return false;
    }

    // Exact /center/:slug dashboard root
    if (segments.length === 2) {
      return (
        normalizedRole === 'PLATFORM_OWNER' ||
        normalizedRole === 'CENTER_ADMIN' ||
        normalizedRole === 'BRANCH_MANAGER' ||
        normalizedRole === 'ACCOUNTANT' ||
        normalizedRole === 'RECEPTIONIST'
      );
    }

    const subPath = `/${segments.slice(2).join('/')}`;

    if (
      matchesSubroute(subPath, '/admin') ||
      matchesSubroute(subPath, '/activity-log') ||
      matchesSubroute(subPath, '/subscription') ||
      matchesSubroute(subPath, '/teachers')
    ) {
      return normalizedRole === 'PLATFORM_OWNER' || normalizedRole === 'CENTER_ADMIN';
    }

    if (matchesSubroute(subPath, '/branch')) {
      return (
        normalizedRole === 'PLATFORM_OWNER' ||
        normalizedRole === 'CENTER_ADMIN' ||
        normalizedRole === 'BRANCH_MANAGER'
      );
    }

    if (matchesSubroute(subPath, '/accountant')) {
      return (
        normalizedRole === 'PLATFORM_OWNER' ||
        normalizedRole === 'CENTER_ADMIN' ||
        normalizedRole === 'ACCOUNTANT'
      );
    }

    if (matchesSubroute(subPath, '/finance')) {
      return (
        normalizedRole === 'PLATFORM_OWNER' ||
        normalizedRole === 'CENTER_ADMIN' ||
        normalizedRole === 'BRANCH_MANAGER' ||
        normalizedRole === 'ACCOUNTANT'
      );
    }

    if (matchesSubroute(subPath, '/reception')) {
      return (
        normalizedRole === 'PLATFORM_OWNER' ||
        normalizedRole === 'CENTER_ADMIN' ||
        normalizedRole === 'BRANCH_MANAGER' ||
        normalizedRole === 'RECEPTIONIST'
      );
    }

    if (matchesSubroute(subPath, '/students')) {
      return (
        normalizedRole === 'PLATFORM_OWNER' ||
        normalizedRole === 'CENTER_ADMIN' ||
        normalizedRole === 'BRANCH_MANAGER' ||
        normalizedRole === 'ACCOUNTANT' ||
        normalizedRole === 'RECEPTIONIST'
      );
    }

    if (
      matchesSubroute(subPath, '/sessions') ||
      matchesSubroute(subPath, '/stages') ||
      matchesSubroute(subPath, '/subjects') ||
      matchesSubroute(subPath, '/branches') ||
      matchesSubroute(subPath, '/branches-list') ||
      matchesSubroute(subPath, '/videos') ||
      matchesSubroute(subPath, '/notifications')
    ) {
      return (
        normalizedRole === 'PLATFORM_OWNER' ||
        normalizedRole === 'CENTER_ADMIN' ||
        normalizedRole === 'BRANCH_MANAGER'
      );
    }

    if (matchesSubroute(subPath, '/materials')) {
      return (
        normalizedRole === 'PLATFORM_OWNER' ||
        normalizedRole === 'CENTER_ADMIN' ||
        normalizedRole === 'BRANCH_MANAGER' ||
        normalizedRole === 'TEACHER'
      );
    }

    if (matchesSubroute(subPath, '/exams/run') || matchesSubroute(subPath, '/exams/runner')) {
      return (
        normalizedRole === 'PLATFORM_OWNER' ||
        normalizedRole === 'CENTER_ADMIN' ||
        normalizedRole === 'BRANCH_MANAGER' ||
        normalizedRole === 'TEACHER' ||
        normalizedRole === 'STUDENT'
      );
    }

    if (matchesSubroute(subPath, '/exams/printable') || matchesSubroute(subPath, '/exams')) {
      return (
        normalizedRole === 'PLATFORM_OWNER' ||
        normalizedRole === 'CENTER_ADMIN' ||
        normalizedRole === 'BRANCH_MANAGER' ||
        normalizedRole === 'TEACHER'
      );
    }

    if (matchesSubroute(subPath, '/student-portal')) {
      return normalizedRole === 'PLATFORM_OWNER' || normalizedRole === 'STUDENT';
    }

    if (matchesSubroute(subPath, '/parent-portal')) {
      return normalizedRole === 'PLATFORM_OWNER' || normalizedRole === 'PARENT';
    }

    if (matchesSubroute(subPath, '/profile')) {
      return true;
    }

    // Any unknown subroute inside a center defaults to owner/admin only (e.g. renders not-found)
    return normalizedRole === 'PLATFORM_OWNER' || normalizedRole === 'CENTER_ADMIN';
  }

  return false;
}

function isSafeRelativeInternalUrl(raw: string): boolean {
  if (!raw.startsWith('/')) return false;
  if (raw.startsWith('//') || raw.startsWith('/\\')) return false;
  if (raw.includes('\\')) return false;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return false;

  const cleanPath = stripPathname(raw);
  if (
    cleanPath === '/' ||
    cleanPath === '/login' ||
    cleanPath.startsWith('/login/') ||
    cleanPath === '/auth/refresh' ||
    cleanPath.startsWith('/auth/refresh/') ||
    cleanPath.startsWith('/api/')
  ) {
    return false;
  }
  return true;
}

/**
 * Validates a `?redirect=` or `?next=` URL against open-redirect payloads AND
 * role/tenant authorization, falling back cleanly to the user's dedicated portal.
 */
export function resolveSafeRedirectUrl(
  rawRedirect: string | null | undefined,
  role: UserRole | string,
  userTenantSlug?: string | null,
  fallbackUrl?: string
): string {
  const defaultPortal = resolvePortalRouteForRole(role, userTenantSlug);
  const safeFallback =
    fallbackUrl &&
    isSafeRelativeInternalUrl(fallbackUrl.trim()) &&
    isPathAllowedForRole(fallbackUrl.trim(), role, userTenantSlug)
      ? fallbackUrl.trim()
      : defaultPortal;

  if (!rawRedirect || typeof rawRedirect !== 'string') {
    return safeFallback;
  }

  const trimmed = rawRedirect.trim();
  if (!trimmed || !isSafeRelativeInternalUrl(trimmed)) {
    return safeFallback;
  }

  if (!isPathAllowedForRole(trimmed, role, userTenantSlug)) {
    return safeFallback;
  }

  return trimmed;
}

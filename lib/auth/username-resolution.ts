import type { Tenant } from '@/lib/dal/types';
import { createServerFirestoreStore } from '@/lib/firebase/server';
import { teacherPasswordEmail } from '@/lib/teachers/profile';

export interface SystemUsernameMatch {
  email: string;
  tenantSlug?: string | null;
}

export async function lookupSystemUsernameRecord(username: string): Promise<SystemUsernameMatch | null> {
  const store = await createServerFirestoreStore({ callerIdToken: '', requireServiceAccount: true });
  const usernameDoc = await store.getDocument<{ email?: string; tenantSlug?: string }>(
    `system_usernames/${username}`
  );
  if (usernameDoc.exists && usernameDoc.data?.email) {
    return {
      email: usernameDoc.data.email,
      tenantSlug: usernameDoc.data.tenantSlug || null,
    };
  }
  return null;
}

export interface ResolveUsernameOptions {
  identifier: string;
  tenants: Tenant[];
  lookupSystemUsername?: (username: string) => Promise<SystemUsernameMatch | null>;
  maxCandidates?: number;
}

export interface ResolvedUsernameCandidates {
  mappedTenantSlug: string | null;
  candidates: string[];
}

function addCandidate(bucket: Set<string>, rawEmail: string | undefined | null, maxCandidates: number): void {
  if (bucket.size >= maxCandidates) return;
  const normalized = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  if (normalized && normalized.includes('@')) {
    bucket.add(normalized);
  }
}

/**
 * Resolves a login or password-reset identifier (email or username) into an ordered,
 * deduplicated list of candidate Firebase Auth emails. Supports platform aliases,
 * system_usernames mappings, center adminUsername/adminEmail mappings, and
 * multi-tenant teacher synthetic emails (including legacy al-maher migration).
 */
export async function resolveUsernameCandidateEmails({
  identifier,
  tenants,
  lookupSystemUsername,
  maxCandidates = 10,
}: ResolveUsernameOptions): Promise<ResolvedUsernameCandidates> {
  const clean = identifier.trim().toLowerCase();
  if (!clean) {
    return { mappedTenantSlug: null, candidates: [] };
  }

  if (clean.includes('@')) {
    return { mappedTenantSlug: null, candidates: [clean] };
  }

  const candidates = new Set<string>();
  let mappedTenantSlug: string | null = null;

  if (clean === 'owner') {
    addCandidate(candidates, 'owner@yallacenter.com', maxCandidates);
  } else if (clean === 'admin') {
    addCandidate(candidates, 'admin@yallacenter.com', maxCandidates);
  }

  if (lookupSystemUsername) {
    try {
      const mapped = await lookupSystemUsername(clean);
      if (mapped?.email) {
        addCandidate(candidates, mapped.email, maxCandidates);
        if (mapped.tenantSlug) {
          mappedTenantSlug = mapped.tenantSlug.trim().toLowerCase() || null;
        }
      }
    } catch {
      // Ignore directory lookup failures when service-account credentials are unavailable
    }
  }

  const orderedTenants = [
    ...tenants.filter((t) => t.isActive !== false),
    ...tenants.filter((t) => t.isActive === false),
  ];

  // Match center admin username or center slug against tenant contact/admin emails
  for (const tenant of orderedTenants) {
    const tenantSlug = tenant.slug?.trim().toLowerCase();
    const adminUsername = tenant.adminUsername?.trim().toLowerCase();
    if (adminUsername === clean || (tenantSlug && tenantSlug === clean)) {
      addCandidate(candidates, tenant.adminEmail, maxCandidates);
      addCandidate(candidates, tenant.email, maxCandidates);
      if (!mappedTenantSlug && tenantSlug) {
        mappedTenantSlug = tenantSlug;
      }
    }
  }

  // Fallback to synthetic teacher emails across active centers (prioritizing mapped tenant)
  const teacherTenants = mappedTenantSlug
    ? [
        ...orderedTenants.filter((t) => t.slug?.trim().toLowerCase() === mappedTenantSlug),
        ...orderedTenants.filter((t) => t.slug?.trim().toLowerCase() !== mappedTenantSlug),
      ]
    : orderedTenants;

  for (const tenant of teacherTenants) {
    if (candidates.size >= maxCandidates) break;
    const slug = tenant.slug?.trim().toLowerCase();
    if (!slug) continue;
    addCandidate(candidates, teacherPasswordEmail(slug, clean), maxCandidates);
    if (slug === 'elmaher') {
      addCandidate(candidates, teacherPasswordEmail('al-maher', clean), maxCandidates);
    }
  }

  return {
    mappedTenantSlug,
    candidates: Array.from(candidates).slice(0, maxCandidates),
  };
}

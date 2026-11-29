import { getFreshFirebaseIdToken } from '@/lib/firebase/client';

/**
 * Builds request headers for Educational Video LMS API calls, resolving the active
 * Firebase ID token from context or Firebase Auth client state.
 */
export async function getVideoAuthHeaders(
  preferredToken?: string | null,
  includeJsonContentType = false
): Promise<Record<string, string>> {
  const token =
    preferredToken?.trim() ||
    (await getFreshFirebaseIdToken().catch(() => null))?.trim() ||
    '';
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

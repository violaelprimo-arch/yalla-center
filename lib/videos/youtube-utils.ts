/**
 * Yalla Center - YouTube Policy-Compliant Parsing & Cryptographic Code Utilities
 * Path: lib/videos/youtube-utils.ts
 */

/**
 * Extracts and strictly validates an 11-character YouTube video ID.
 * Supports:
 * - https://www.youtube.com/watch?v=VIDEO_ID
 * - https://youtu.be/VIDEO_ID
 * - https://m.youtube.com/watch?v=VIDEO_ID
 * - https://www.youtube.com/embed/VIDEO_ID
 *
 * Explicitly rejects:
 * - Arbitrary iframe/embed HTML
 * - Non-YouTube hosts
 * - Malicious URLs or scripts
 */
export function extractYouTubeVideoId(urlOrId: string): string | null {
  if (!urlOrId || typeof urlOrId !== 'string') return null;

  const trimmed = urlOrId.trim();

  // If already a clean 11-character YouTube ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const hostname = parsed.hostname.toLowerCase();

    // Must be YouTube domain
    const isYouTube =
      hostname === 'youtube.com' ||
      hostname === 'www.youtube.com' ||
      hostname === 'm.youtube.com' ||
      hostname === 'youtu.be';

    if (!isYouTube) return null;

    if (hostname === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0].split('?')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (parsed.pathname.startsWith('/embed/')) {
      const id = parsed.pathname.slice('/embed/'.length).split('/')[0].split('?')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (parsed.pathname === '/watch') {
      const id = parsed.searchParams.get('v');
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Builds policy-compliant YouTube IFrame Player embed URL.
 * Complies with official YouTube API Terms of Service:
 * - Uses standard www.youtube-nocookie.com domain
 * - Enables JS API for verified playback event listeners
 * - Avoids illegal attempts to strip branding or hide controls
 */
export function buildPolicyCompliantEmbedUrl(
  videoId: string,
  options?: { origin?: string; autoplay?: boolean }
): string {
  const params = new URLSearchParams({
    enablejsapi: '1',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
  });

  if (options?.origin) {
    params.set('origin', options.origin);
  }
  if (options?.autoplay) {
    params.set('autoplay', '1');
  }

  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
}

/**
 * Generates high-entropy, human-friendly activation code.
 * Format: VID-<4 chars>-<4 chars> (e.g., VID-K7X9-M2W4)
 * Uses crypto.getRandomValues for cryptographic randomness.
 */
export function generateSecureActivationCode(): string {
  const charset = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // Excludes ambiguous 0, 1, I, O
  const randomBytes = new Uint8Array(8);

  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(randomBytes);
  } else {
    // Fallback for edge cases
    for (let i = 0; i < 8; i++) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let code = 'VID-';
  for (let i = 0; i < 4; i++) {
    code += charset[randomBytes[i] % charset.length];
  }
  code += '-';
  for (let i = 4; i < 8; i++) {
    code += charset[randomBytes[i] % charset.length];
  }

  return code;
}

/**
 * Generates an array of unique high-entropy activation codes.
 */
export function generateActivationCodes(count: number): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    codes.add(generateSecureActivationCode());
  }
  return Array.from(codes);
}

/**
 * Computes SHA-256 hash of activation code for secure at-rest storage.
 */
export async function hashActivationCode(rawCode: string): Promise<string> {
  const normalized = rawCode.trim().toUpperCase().replace(/\s+/g, '');
  const encoder = new TextEncoder();
  const data = encoder.encode(normalized);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Node.js crypto fallback
  try {
    const nodeCrypto = await import('crypto');
    return nodeCrypto.createHash('sha256').update(normalized).digest('hex');
  } catch {
    // Basic deterministic hash fallback if subtle crypto unavailable
    let hash = 0;
    for (let i = 0; i < normalized.length; i++) {
      hash = (hash << 5) - hash + normalized.charCodeAt(i);
      hash |= 0;
    }
    return `fallback_${Math.abs(hash)}`;
  }
}

export const hashVideoCode = hashActivationCode;


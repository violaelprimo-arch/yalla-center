import { createHash } from 'crypto';
import type { NextRequest } from 'next/server';
import { createServerFirestoreStore, type ILessonScoreStore } from '@/lib/firebase/server';
import {
  INITIAL_COMMUNICATION_SETTINGS,
  INITIAL_WEBSITE_CONFIG,
} from '@/lib/saas/service';
import type {
  PlatformCommunicationSettings,
  WebsiteConfig,
  WebsiteSpecialOffer,
} from '@/lib/saas/types';

export const WEBSITE_DRAFT_PATH = 'platform_config/website_draft';
export const WEBSITE_PUBLISHED_PATH = 'platform_config/website_published';
export const COMMUNICATION_SETTINGS_PATH = 'platform_config/communication_settings';

export const EGYPTIAN_MOBILE_REGEX = /^01[0125]\d{8}$/;

export function cairoTodayYmd(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function normalizeEgyptianPhone(raw: string): string {
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const normalizedDigits = String(raw || '')
    .trim()
    .replace(/[٠-٩]/g, (ch) => String(arabicDigits.indexOf(ch)))
    .replace(/[\s\-().+]/g, '');
  if (normalizedDigits.startsWith('201') && normalizedDigits.length === 12) {
    return normalizedDigits.slice(1);
  }
  if (normalizedDigits.startsWith('00201') && normalizedDigits.length === 14) {
    return normalizedDigits.slice(3);
  }
  return normalizedDigits;
}

export function isValidEgyptianMobile(raw: string): boolean {
  return EGYPTIAN_MOBILE_REGEX.test(normalizeEgyptianPhone(raw));
}

export function isSpecialOfferActive(
  offer: WebsiteSpecialOffer | undefined,
  todayYmd = cairoTodayYmd()
): boolean {
  if (!offer?.enabled) return false;
  if (offer.startDate && offer.startDate > todayYmd) return false;
  if (offer.endDate && offer.endDate < todayYmd) return false;
  return true;
}

export function sanitizePublicWebsiteConfig(
  raw: WebsiteConfig,
  todayYmd = cairoTodayYmd()
): WebsiteConfig {
  const testimonials = (raw.testimonials || []).filter(
    (t) => t.approvedForPublish === true
  );
  const offerActive = isSpecialOfferActive(raw.specialOffer, todayYmd);

  return {
    ...INITIAL_WEBSITE_CONFIG,
    ...raw,
    marketingStats: {
      ...INITIAL_WEBSITE_CONFIG.marketingStats!,
      ...(raw.marketingStats || {}),
    },
    specialOffer: {
      ...INITIAL_WEBSITE_CONFIG.specialOffer,
      ...(raw.specialOffer || {}),
      enabled: offerActive,
    },
    testimonials,
  };
}

export async function getPublicWebsiteAndSettings(storeOverride?: ILessonScoreStore): Promise<{
  config: WebsiteConfig;
  settings: PlatformCommunicationSettings;
}> {
  let store: ILessonScoreStore | null = storeOverride ?? null;
  if (!store) {
    store = await createServerFirestoreStore({ callerIdToken: '', requireServiceAccount: false }).catch(() => null);
  }

  let config: WebsiteConfig = INITIAL_WEBSITE_CONFIG;
  let settings: PlatformCommunicationSettings = INITIAL_COMMUNICATION_SETTINGS;

  if (store) {
    try {
      const pubDoc = await store.getDocument<WebsiteConfig>(WEBSITE_PUBLISHED_PATH);
      if (pubDoc.exists && pubDoc.data) {
        config = pubDoc.data;
      }
    } catch {
      // Fallback to default config if Firestore is unreachable or unseeded
    }

    try {
      const settingsDoc = await store.getDocument<PlatformCommunicationSettings>(
        COMMUNICATION_SETTINGS_PATH
      );
      if (settingsDoc.exists && settingsDoc.data) {
        settings = { ...INITIAL_COMMUNICATION_SETTINGS, ...settingsDoc.data };
      }
    } catch {
      // Fallback to default communication settings
    }
  }

  return {
    config: sanitizePublicWebsiteConfig(config),
    settings,
  };
}

export function extractClientIp(req: NextRequest): string {
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  return '127.0.0.1';
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export async function checkPublicRateLimit(
  store: ILessonScoreStore,
  bucketKey: string,
  maxRequests = 5,
  windowSeconds = 900
): Promise<{ allowed: boolean; remaining: number }> {
  const docPath = `public_rate_limits/${sha256Hex(bucketKey)}`;
  const nowMs = Date.now();
  const windowMs = windowSeconds * 1000;

  try {
    const existing = await store.getDocument<{ count: number; windowStartMs: number }>(docPath);
    if (existing.exists && existing.data) {
      const elapsed = nowMs - (existing.data.windowStartMs || 0);
      if (elapsed < windowMs) {
        if ((existing.data.count || 0) >= maxRequests) {
          return { allowed: false, remaining: 0 };
        }
        const nextCount = (existing.data.count || 0) + 1;
        await store.commit([
          {
            type: 'set',
            documentPath: docPath,
            data: {
              count: nextCount,
              windowStartMs: existing.data.windowStartMs,
              updatedAt: new Date(nowMs).toISOString(),
            },
          },
        ]);
        return { allowed: true, remaining: Math.max(0, maxRequests - nextCount) };
      }
    }

    await store.commit([
      {
        type: 'set',
        documentPath: docPath,
        data: {
          count: 1,
          windowStartMs: nowMs,
          updatedAt: new Date(nowMs).toISOString(),
        },
      },
    ]);
    return { allowed: true, remaining: maxRequests - 1 };
  } catch {
    // Fail open only if rate-limit store itself cannot be reached
    return { allowed: true, remaining: maxRequests };
  }
}

export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp: string
): Promise<{ ok: boolean; error?: string }> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { ok: true };
  }
  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    return { ok: false, error: 'يرجى إتمام التحقق الأمني (Cloudflare Turnstile) قبل الإرسال.' };
  }

  try {
    const formData = new URLSearchParams();
    formData.set('secret', secret);
    formData.set('response', cleanToken);
    if (remoteIp && remoteIp !== '127.0.0.1') {
      formData.set('remoteip', remoteIp);
    }

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formData.toString(),
    });
    const data = (await res.json().catch(() => null)) as { success?: boolean } | null;
    if (!res.ok || !data?.success) {
      return { ok: false, error: 'فشل التحقق الأمني (Turnstile). يرجى إعادة المحاولة.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'تعذّر التحقق من خدمة الحماية، يرجى المحاولة مرة أخرى.' };
  }
}

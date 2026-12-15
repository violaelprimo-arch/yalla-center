import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  isSpecialOfferActive,
  isValidEgyptianMobile,
  normalizeEgyptianPhone,
  sanitizePublicWebsiteConfig,
} from '@/lib/saas/public-server';
import { INITIAL_WEBSITE_CONFIG } from '@/lib/saas/service';

const mockDocs = new Map<string, Record<string, unknown>>();

vi.mock('@/lib/firebase/server', () => ({
  createServerFirestoreStore: vi.fn(async () => ({
    getDocument: vi.fn(async (path: string) => {
      const data = mockDocs.get(path);
      return data ? { exists: true, data } : { exists: false };
    }),
    commit: vi.fn(async (writes: Array<{ type: string; documentPath: string; data?: Record<string, unknown>; currentDocument?: { exists?: boolean } }>) => {
      for (const w of writes) {
        if (w.currentDocument?.exists === false && mockDocs.has(w.documentPath)) {
          const err = new Error('ALREADY_EXISTS') as Error & { status?: number; code?: string };
          err.status = 409;
          err.code = 'ALREADY_EXISTS';
          throw err;
        }
        if (w.type === 'set' && w.data) {
          mockDocs.set(w.documentPath, w.data);
        }
      }
    }),
  })),
  extractBearerToken: vi.fn(() => null),
  FirebaseAuthError: class FirebaseAuthError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
  hasPlatformOwnerClaim: vi.fn(() => false),
  verifyFirebaseIdToken: vi.fn(),
}));

import { POST as submitLead } from '@/app/api/public/leads/route';
import { POST as votePoll } from '@/app/api/public/poll/vote/route';

describe('Homepage CMS, Leads & Poll Server Rules', () => {
  beforeEach(() => {
    mockDocs.clear();
  });

  it('validates Egyptian mobile numbers (010, 011, 012, 015 + 8 digits)', () => {
    expect(isValidEgyptianMobile('01012345678')).toBe(true);
    expect(isValidEgyptianMobile('01112345678')).toBe(true);
    expect(isValidEgyptianMobile('01212345678')).toBe(true);
    expect(isValidEgyptianMobile('01512345678')).toBe(true);
    expect(normalizeEgyptianPhone('٠١٠١٢٣٤٥٦٧٨')).toBe('01012345678');
    expect(isValidEgyptianMobile('٠١٠١٢٣٤٥٦٧٨')).toBe(true);

    expect(isValidEgyptianMobile('01912345678')).toBe(false);
    expect(isValidEgyptianMobile('0101234567')).toBe(false);
    expect(isValidEgyptianMobile('0223456789')).toBe(false);
  });

  it('auto-expires specialOffer after endDate and filters unapproved testimonials', () => {
    const expiredOffer = {
      ...INITIAL_WEBSITE_CONFIG.specialOffer,
      enabled: true,
      startDate: '2026-01-01',
      endDate: '2026-02-01',
    };
    expect(isSpecialOfferActive(expiredOffer, '2026-02-02')).toBe(false);
    expect(isSpecialOfferActive(expiredOffer, '2026-02-01')).toBe(true);

    const sanitized = sanitizePublicWebsiteConfig(
      {
        ...INITIAL_WEBSITE_CONFIG,
        specialOffer: expiredOffer,
        testimonials: [
          {
            id: 't1',
            name: 'معتمد',
            role: 'مدير',
            centerName: 'سنتر 1',
            quote: 'ممتاز',
            rating: 5,
            approvedForPublish: true,
          },
          {
            id: 't2',
            name: 'غير معتمد',
            role: 'معلم',
            centerName: 'سنتر 2',
            quote: 'قيد المراجعة',
            rating: 5,
            approvedForPublish: false,
          },
        ],
      },
      '2026-02-02'
    );

    expect(sanitized.specialOffer.enabled).toBe(false);
    expect(sanitized.testimonials).toHaveLength(1);
    expect(sanitized.testimonials[0].id).toBe('t1');
  });

  it('rejects honeypot, rejects non-Egyptian phones, enforces rate limit, and saves valid subscription leads', async () => {
    // 1. Honeypot
    const botReq = new NextRequest('https://yalla-center.fathyelprimo.workers.dev/api/public/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '1.2.3.4' },
      body: JSON.stringify({
        kind: 'subscription',
        centerName: 'سنتر التجربة',
        contactPerson: 'أحمد',
        phone: '01012345678',
        email: 'a@b.com',
        website_url: 'https://spam.invalid',
      }),
    });
    expect((await submitLead(botReq)).status).toBe(400);

    // 2. Invalid phone
    const badPhoneReq = new NextRequest('https://yalla-center.fathyelprimo.workers.dev/api/public/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '1.2.3.4' },
      body: JSON.stringify({
        kind: 'subscription',
        centerName: 'سنتر التجربة',
        contactPerson: 'أحمد',
        phone: '01912345678',
        email: 'a@b.com',
      }),
    });
    expect((await submitLead(badPhoneReq)).status).toBe(400);

    // 3. Valid requests up to rate limit (5), 6th returns 429
    for (let i = 0; i < 5; i++) {
      const okReq = new NextRequest('https://yalla-center.fathyelprimo.workers.dev/api/public/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '5.6.7.8' },
        body: JSON.stringify({
          kind: 'subscription',
          centerName: `سنتر ${i}`,
          contactPerson: 'أ. محمود',
          phone: '01012345678',
          email: 'owner@center.com',
        }),
      });
      const res = await submitLead(okReq);
      expect(res.status).toBe(200);
    }

    const rateLimitedReq = new NextRequest('https://yalla-center.fathyelprimo.workers.dev/api/public/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '5.6.7.8' },
      body: JSON.stringify({
        kind: 'subscription',
        centerName: 'سنتر 6',
        contactPerson: 'أ. محمود',
        phone: '01012345678',
        email: 'owner@center.com',
      }),
    });
    expect((await submitLead(rateLimitedReq)).status).toBe(429);
  });

  it('enforces one poll vote per visitor on the server', async () => {
    const firstVote = new NextRequest('https://yalla-center.fathyelprimo.workers.dev/api/public/poll/vote', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '9.9.9.9',
        'user-agent': 'VitestBrowser/1.0',
      },
      body: JSON.stringify({ optionId: INITIAL_WEBSITE_CONFIG.activePoll!.options[0].id }),
    });
    const res1 = await votePoll(firstVote);
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as { poll: { totalVotes: number } };
    expect(body1.poll.totalVotes).toBe(INITIAL_WEBSITE_CONFIG.activePoll!.totalVotes + 1);

    // Second vote from same visitor (even without cookie) must fail with 409
    const secondVote = new NextRequest('https://yalla-center.fathyelprimo.workers.dev/api/public/poll/vote', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': '9.9.9.9',
        'user-agent': 'VitestBrowser/1.0',
      },
      body: JSON.stringify({ optionId: INITIAL_WEBSITE_CONFIG.activePoll!.options[1].id }),
    });
    const res2 = await votePoll(secondVote);
    expect(res2.status).toBe(409);
  });
});

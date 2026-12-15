import { describe, expect, it, vi } from 'vitest';
import {
  buildSanitizedErrorPayload,
  parseSentryDsn,
  reportErrorToSentry,
  scrubPiiObject,
  scrubPiiText,
} from '@/lib/observability/error-reporter';

describe('PII-Free Sentry Error Reporter', () => {
  it('scrubs Egyptian phones, emails, JWTs, Bearer tokens, and sensitive object fields', () => {
    const raw =
      'Failed for user ahmed@example.com phone 01012345678 token Bearer abc.def.ghi jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature12345';
    const cleaned = scrubPiiText(raw);
    expect(cleaned).not.toContain('ahmed@example.com');
    expect(cleaned).not.toContain('01012345678');
    expect(cleaned).not.toContain('abc.def.ghi');
    expect(cleaned).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(cleaned).toContain('[REDACTED_EMAIL]');
    expect(cleaned).toContain('[REDACTED_PHONE]');
    expect(cleaned).toContain('Bearer [REDACTED]');

    const obj = scrubPiiObject({
      email: 'test@yalla.com',
      phone: '01122334455',
      route: '/center/elmaher/finance',
    });
    expect(obj.email).toBe('[REDACTED]');
    expect(obj.phone).toBe('[REDACTED]');
    expect(obj.route).toBe('/center/elmaher/finance');
  });

  it('parses Sentry DSN and sends scrubbed envelope without PII', async () => {
    const parsed = parseSentryDsn('https://publickey123@o12345.ingest.sentry.io/67890');
    expect(parsed).toEqual({
      envelopeUrl: 'https://o12345.ingest.sentry.io/api/67890/envelope/',
      publicKey: 'publickey123',
    });

    const mockFetch = vi.fn(async () => new Response('', { status: 200 })) as unknown as typeof fetch;
    const res = await reportErrorToSentry(
      new Error('Payment failed for parent@test.com 01234567890'),
      { source: 'server', route: '/api/center/elmaher/finance' },
      { dsn: 'https://publickey123@o12345.ingest.sentry.io/67890', fetchImpl: mockFetch }
    );

    expect(res.sent).toBe(true);
    expect(res.payload.message).not.toContain('parent@test.com');
    expect(res.payload.message).not.toContain('01234567890');
    expect(buildSanitizedErrorPayload(new Error('01512345678'), { source: 'client' }).message).toBe(
      '[REDACTED_PHONE]'
    );
  });
});

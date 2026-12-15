import { describe, expect, it } from 'vitest';
import {
  buildOtpAuthUri,
  generateTotpCode,
  generateTotpSecret,
  isTotpRequiredForRole,
  verifyTotpCode,
} from '@/lib/auth/totp';
import {
  signTotpVerifiedCookie,
  verifyTotpVerifiedCookie,
} from '@/lib/auth/totp-cookie';

describe('Feature 6: Mandatory TOTP 2FA for Owner, Center Admin & Accountant', () => {
  it('enforces 2FA only for PLATFORM_OWNER, CENTER_ADMIN, and ACCOUNTANT', () => {
    expect(isTotpRequiredForRole('PLATFORM_OWNER')).toBe(true);
    expect(isTotpRequiredForRole('CENTER_ADMIN')).toBe(true);
    expect(isTotpRequiredForRole('ACCOUNTANT')).toBe(true);
    expect(isTotpRequiredForRole('TEACHER')).toBe(false);
    expect(isTotpRequiredForRole('STUDENT')).toBe(false);
    expect(isTotpRequiredForRole('PARENT')).toBe(false);
  });

  it('generates valid Base32 TOTP secrets, otpauth URIs, and verifies 6-digit RFC 6238 codes', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);

    const uri = buildOtpAuthUri({ secret, accountName: 'owner@yallacenter.com' });
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain(`secret=${secret}`);

    const nowMs = 1_765_000_000_000;
    const code = generateTotpCode(secret, nowMs);
    expect(code).toMatch(/^\d{6}$/);

    expect(verifyTotpCode(secret, code, 1, nowMs)).toBe(true);
    expect(verifyTotpCode(secret, code, 1, nowMs + 30_000)).toBe(true);
    expect(verifyTotpCode(secret, '000000', 0, nowMs)).toBe(
      code === '000000'
    );
  });

  it('signs and verifies Edge-compatible yc_2fa session cookies bound to uid', async () => {
    const cookie = await signTotpVerifiedCookie('uid-owner-1', 600);
    expect(await verifyTotpVerifiedCookie(cookie, 'uid-owner-1')).toBe(true);
    expect(await verifyTotpVerifiedCookie(cookie, 'uid-other')).toBe(false);
    expect(await verifyTotpVerifiedCookie(`${cookie}tamper`, 'uid-owner-1')).toBe(false);
  });
});

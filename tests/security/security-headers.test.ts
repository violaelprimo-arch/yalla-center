import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';
import { isPortalHtmlPath, SECURITY_HEADERS } from '@/lib/security/headers';
import nextConfig from '@/next.config.mjs';

describe('Security Headers, CSP & Cache-Control Enforcement', () => {
  it('disables x-powered-by in next.config.mjs', () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it('defines all required security headers on /login response', async () => {
    const req = new NextRequest('https://yalla-center.fathyelprimo.workers.dev/login');
    const res = await middleware(req);

    expect(res.headers.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains; preload'
    );
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('Permissions-Policy')).toBe(
      'camera=(self), microphone=(), geolocation=()'
    );

    const csp = res.headers.get('Content-Security-Policy') || '';
    expect(res.headers.get('Content-Security-Policy-Report-Only')).toBeNull();
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("media-src 'self' blob:");
    expect(csp).toContain('https://accounts.google.com');
    expect(csp).toContain('https://yalla-center.firebaseapp.com');
    expect(csp).toContain('https://*.googleapis.com');
    expect(csp).toContain('https://fonts.gstatic.com');
  });

  it('sets no-store/private Cache-Control on portal HTML paths', async () => {
    for (const path of ['/login', '/owner', '/center/elmaher', '/teacher/elmaher']) {
      expect(isPortalHtmlPath(path)).toBe(true);
      const req = new NextRequest(`https://yalla-center.fathyelprimo.workers.dev${path}`);
      const res = await middleware(req);
      expect(res.headers.get('Cache-Control')).toContain('no-store');
      expect(res.headers.get('Cache-Control')).toContain('private');
    }
  });

  it('does not treat static assets or API routes as portal HTML paths', () => {
    expect(isPortalHtmlPath('/_next/static/chunks/main.js')).toBe(false);
    expect(isPortalHtmlPath('/api/auth/me')).toBe(false);
    expect(Object.keys(SECURITY_HEADERS).length).toBeGreaterThanOrEqual(6);
  });
});

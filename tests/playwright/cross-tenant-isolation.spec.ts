import { expect, test } from '@playwright/test';

test.describe('Cross-Tenant Isolation (Center A -> Center B)', () => {
  const centerAHeaders = {
    'x-user-role': 'CENTER_ADMIN',
    'x-tenant-slug': 'center-a',
    'x-user-id': 'uid-admin-center-a',
  };

  test('blocks Center A user from opening Center B pages and redirects back to Center A', async ({
    request,
  }) => {
    for (const target of [
      '/center/center-b',
      '/center/center-b/students',
      '/center/center-b/finance',
      '/center/center-b/reception',
      '/teacher/center-b',
    ]) {
      const res = await request.get(target, {
        maxRedirects: 0,
        headers: centerAHeaders,
      });
      expect(res.status(), `Center A must be blocked from ${target}`).toBe(307);
      const location = res.headers()['location'] || '';
      expect(location).not.toContain('center-b');
    }
  });

  test('returns 403 FORBIDDEN when Center A user calls Center B API endpoints', async ({
    request,
  }) => {
    for (const apiPath of [
      '/api/center/center-b/students',
      '/api/center/center-b/finance',
      '/api/center/center-b/teachers',
    ]) {
      const res = await request.get(apiPath, {
        maxRedirects: 0,
        headers: centerAHeaders,
      });
      expect(res.status(), `Center A API call to ${apiPath} must return 403`).toBe(403);
    }
  });
});

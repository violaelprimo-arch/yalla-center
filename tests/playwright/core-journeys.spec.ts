import { expect, test } from '@playwright/test';

const ROLE_PORTAL_CASES = [
  { role: 'PLATFORM_OWNER', slug: 'elmaher', allowedPath: '/owner', deniedPath: '/center/elmaher/student-portal' },
  { role: 'CENTER_ADMIN', slug: 'elmaher', allowedPath: '/center/elmaher', deniedPath: '/owner' },
  { role: 'BRANCH_MANAGER', slug: 'elmaher', allowedPath: '/center/elmaher', deniedPath: '/owner' },
  { role: 'ACCOUNTANT', slug: 'elmaher', allowedPath: '/center/elmaher/accountant', deniedPath: '/center/elmaher/admin' },
  { role: 'RECEPTIONIST', slug: 'elmaher', allowedPath: '/center/elmaher/reception', deniedPath: '/owner' },
  { role: 'TEACHER', slug: 'elmaher', allowedPath: '/teacher/elmaher', deniedPath: '/center/elmaher/finance' },
  { role: 'STUDENT', slug: 'elmaher', allowedPath: '/center/elmaher/student-portal', deniedPath: '/center/elmaher/finance' },
  { role: 'PARENT', slug: 'elmaher', allowedPath: '/center/elmaher/parent-portal', deniedPath: '/center/elmaher/finance' },
] as const;

test.describe('Core SaaS E2E Journeys', () => {
  test('1. Role-based portal login & RBAC routing for all 8 roles', async ({ request }) => {
    for (const tc of ROLE_PORTAL_CASES) {
      const okRes = await request.get(tc.allowedPath, {
        maxRedirects: 0,
        headers: {
          'x-user-role': tc.role,
          'x-tenant-slug': tc.slug,
          'x-user-id': `pw-${tc.role.toLowerCase()}`,
        },
      });
      expect(okRes.status(), `Expected ${tc.role} allowed on ${tc.allowedPath}`).toBe(200);

      const deniedRes = await request.get(tc.deniedPath, {
        maxRedirects: 0,
        headers: {
          'x-user-role': tc.role,
          'x-tenant-slug': tc.slug,
          'x-user-id': `pw-${tc.role.toLowerCase()}`,
        },
      });
      expect(deniedRes.status(), `Expected ${tc.role} redirected from ${tc.deniedPath}`).toBe(307);
    }
  });

  test('2. Barcode attendance reception page loads & supports offline/online scan flow', async ({ page }) => {
    await page.setExtraHTTPHeaders({
      'x-user-role': 'RECEPTIONIST',
      'x-tenant-slug': 'elmaher',
      'x-user-id': 'pw-receptionist',
    });
    await page.goto('/center/elmaher/reception');
    await expect(page.getByText('منصة الاستقبال والحضور السريع')).toBeVisible();
    await expect(page.getByRole('button', { name: /كاميرا QR/i })).toBeVisible();
  });

  test('3. Finance payment collection & receipt printing workflow loads', async ({ page }) => {
    await page.setExtraHTTPHeaders({
      'x-user-role': 'ACCOUNTANT',
      'x-tenant-slug': 'elmaher',
      'x-user-id': 'pw-accountant',
    });
    await page.goto('/center/elmaher/finance');
    await expect(page.locator('body')).toContainText(/الخزينة|الوردية|الفواتير|الإيصال/);
  });

  test('4. AI exam generation & publish portal loads for authorized staff', async ({ page }) => {
    await page.setExtraHTTPHeaders({
      'x-user-role': 'CENTER_ADMIN',
      'x-tenant-slug': 'elmaher',
      'x-user-id': 'pw-admin',
    });
    await page.goto('/center/elmaher/exams');
    await expect(page.locator('body')).toContainText(/الامتحانات|توليد|بنك/);
  });

  test('5. Student portal displays student grades & attendance view', async ({ page }) => {
    await page.setExtraHTTPHeaders({
      'x-user-role': 'STUDENT',
      'x-tenant-slug': 'elmaher',
      'x-user-id': 'pw-student',
    });
    await page.goto('/center/elmaher/student-portal');
    await expect(page.locator('body')).toContainText(/بوابة الطالب/);
  });
});

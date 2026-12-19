import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Firestore Rules Teacher Self-Edit & Strict RBAC Invariants (Phase 4)', () => {
  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

  it('restricts teacher_profiles self-update strictly to whitelisted personal/professional keys and locks permissions/contracts/active/login', () => {
    expect(rules).toContain('function isTeacherProfileOwner(docData)');
    expect(rules).toContain('function isValidTeacherSelfProfileUpdate()');

    const helperMatch = rules.match(/function isValidTeacherSelfProfileUpdate\(\)\s*\{[\s\S]*?\n\s*\}/);
    expect(helperMatch).not.toBeNull();
    const body = helperMatch![0];

    const allowedKeysMatch = body.match(/let allowedKeys\s*=\s*\[([\s\S]*?)\];/);
    expect(allowedKeysMatch).not.toBeNull();
    const allowedKeysBlock = allowedKeysMatch![1];
    for (const key of ['fullName', 'phone', 'phone2', 'email', 'bio', 'stages', 'subjectIds', 'specialties', 'avatarData', 'avatarUrl', 'updatedAt', 'version']) {
      expect(allowedKeysBlock).toContain(`'${key}'`);
    }
    for (const forbidden of ['permissions', 'contracts', 'active', 'login', 'tabs', 'role', 'tenantId']) {
      expect(allowedKeysBlock).not.toContain(`'${forbidden}'`);
    }
    expect(body).toContain('affectedKeys().hasOnly(allowedKeys)');
    expect(body).toContain('data.permissions == prev.permissions');
    expect(body).toContain('data.contracts == prev.contracts');
    expect(body).toContain('data.active == prev.active');
    expect(body).toContain('data.login == prev.login');

    const profileBlock = rules.match(/match \/teacher_profiles\/\{profileId\}\s*\{[\s\S]*?\n\s*\}/);
    expect(profileBlock).not.toBeNull();
    expect(profileBlock![0]).toContain('isTeacherProfileOwner(resource.data)');
    expect(profileBlock![0]).toContain('isValidTeacherSelfProfileUpdate()');
    // Teachers must NEVER create or delete teacher_profiles directly
    expect(profileBlock![0]).toMatch(/allow create:\s*if \(isPlatformOwner\(\) \|\| isCenterAdmin/);
    expect(profileBlock![0]).toMatch(/allow delete:\s*if isPlatformOwner\(\) \|\| isCenterAdmin/);
  });

  it('allows teachers to read only their own payroll/rates/advances while keeping all financial writes admin/finance-only', () => {
    expect(rules).toContain('function isTeacherRecordOwner(tenantId, teacherId)');
    for (const col of ['teacher_rates', 'teacher_payroll', 'teacher_advances']) {
      const block = rules.match(new RegExp(`match \\/${col}\\/\\{[^}]+\\}\\s*\\{[\\s\\S]*?\\n\\s*\\}`));
      expect(block).not.toBeNull();
      expect(block![0]).toContain('isTeacherRecordOwner(resource.data.tenantId, resource.data.teacherId)');
      expect(block![0]).toMatch(/allow create:\s*if\s*isTeacherFinanceManager/);
      expect(block![0]).toMatch(/allow update:\s*if\s*isTeacherFinanceManager/);
    }
  });

  it('restricts teacher_extra_sessions approval updates to admins/branch managers and keeps teacher create pending-only', () => {
    const block = rules.match(/match \/teacher_extra_sessions\/\{requestId\}\s*\{[\s\S]*?\n\s*\}/);
    expect(block).not.toBeNull();
    expect(block![0]).toContain("request.resource.data.status == 'pending'");
    expect(block![0]).toContain('isCenterAdmin(resource.data.tenantId)');
  });
});

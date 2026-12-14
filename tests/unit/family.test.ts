import { it, expect } from 'vitest';
import { isLinkedChild } from '@/lib/portal-family';
import type { User } from '@/lib/dal/types';

it('links children only by guardian contact inside their center', () => {
  const parent = { role: 'PARENT', tenantId: 'a', phone: '+20 100 000 0000', email: 'parent@example.test' } as User;
  const student = { role: 'STUDENT', tenantId: 'a', guardianPhone: '٠١٠٠٠٠٠٠٠٠٠', isActive: true } as User;
  expect(isLinkedChild(parent, student)).toBe(true);
  expect(isLinkedChild(parent, { ...student, tenantId: 'b' })).toBe(false);
  expect(isLinkedChild(parent, { ...student, guardianPhone: '', email: parent.email })).toBe(false);
  expect(isLinkedChild(parent, { ...student, guardianPhone: '', guardianEmail: 'PARENT@example.test' })).toBe(true);
  expect(isLinkedChild(parent, { ...student, isActive: false })).toBe(false);
});
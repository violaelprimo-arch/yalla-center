import type { User } from '@/lib/dal/types';

export function normalizeGuardianPhone(value?: string) {
  const digits = (value || '').replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 1632)).replace(/\D/g, '');
  if (/^(?:00)?201\d{9}$/.test(digits)) return '0' + digits.slice(-10);
  return digits;
}

export function isLinkedChild(parent: User, child: User) {
  if (parent.role !== 'PARENT' || child.role !== 'STUDENT' || !child.isActive) return false;
  if (!parent.tenantId || parent.tenantId !== child.tenantId) return false;
  const phone = normalizeGuardianPhone(parent.phone);
  return (phone.length >= 10 && phone === normalizeGuardianPhone(child.guardianPhone)) ||
    (!!parent.email && !!child.guardianEmail &&
      parent.email.trim().toLowerCase() === child.guardianEmail.trim().toLowerCase());
}

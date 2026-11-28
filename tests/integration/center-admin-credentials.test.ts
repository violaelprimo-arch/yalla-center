import { describe, it, expect, beforeEach } from 'vitest';
import {
  createOrUpdateCenterAdminCredentials,
  validateAdminUsername,
} from '@/lib/firebase/center-admin-service';
import type { ILessonScoreStore } from '@/lib/firebase/server';
import type { FirestoreWriteOperation } from '@/lib/firebase/firestore-rest';

class MockMemoryStore implements ILessonScoreStore {
  private docs = new Map<string, Record<string, unknown>>();

  async getDocument<T = Record<string, unknown>>(
    documentPath: string
  ): Promise<{ exists: false } | { exists: true; data: T; updateTime?: string }> {
    const doc = this.docs.get(documentPath);
    if (!doc) return { exists: false };
    return { exists: true, data: JSON.parse(JSON.stringify(doc)) as T, updateTime: '2026-11-29T00:00:00Z' };
  }

  async queryCollection<T = Record<string, unknown>>(
    collectionId: string,
    filters: Array<{ fieldPath: string; op: string; value: unknown }>
  ): Promise<Array<{ data: T; updateTime?: string; id: string }>> {
    const results: Array<{ data: T; updateTime?: string; id: string }> = [];
    for (const [path, data] of this.docs.entries()) {
      if (path.startsWith(`${collectionId}/`)) {
        const id = path.replace(`${collectionId}/`, '');
        let match = true;
        for (const f of filters) {
          if (data[f.fieldPath] !== f.value) {
            match = false;
            break;
          }
        }
        if (match) {
          results.push({ id, data: JSON.parse(JSON.stringify(data)) as T, updateTime: '2026-11-29T00:00:00Z' });
        }
      }
    }
    return results;
  }

  async commit(writes: FirestoreWriteOperation[]): Promise<void> {
    for (const w of writes) {
      if (w.type === 'set') {
        this.docs.set(w.documentPath, { ...(w.data as Record<string, unknown>) });
      } else if (w.type === 'delete') {
        this.docs.delete(w.documentPath);
      }
    }
  }

  seed(path: string, data: Record<string, unknown>) {
    this.docs.set(path, data);
  }
}

describe('Center Administrator Credentials Management', () => {
  let store: MockMemoryStore;

  beforeEach(() => {
    store = new MockMemoryStore();
    store.seed('tenants/tenant-elmaher-001', {
      id: 'tenant-elmaher-001',
      slug: 'elmaher',
      nameAr: 'سنتر الماهر',
      adminName: 'أ. محمود التهامي',
      adminEmail: 'maher@yalla.local',
      adminPhone: '01001234567',
      adminUsername: 'elmaher_admin',
      isActive: true,
    });
  });

  describe('validateAdminUsername', () => {
    it('accepts valid usernames', () => {
      expect(validateAdminUsername('elmaher_admin')).toBe('elmaher_admin');
      expect(validateAdminUsername('AwAeL.2026')).toBe('awael.2026');
      expect(validateAdminUsername('center-123')).toBe('center-123');
    });

    it('rejects short usernames, spaces, and invalid symbols', () => {
      expect(() => validateAdminUsername('ab')).toThrow('بين 3 و 32 حرفاً');
      expect(() => validateAdminUsername('admin name')).toThrow('بدون مسافات');
      expect(() => validateAdminUsername('اسم_عربي')).toThrow('يقبل الحروف الإنجليزية والأرقام');
    });
  });

  describe('createOrUpdateCenterAdminCredentials', () => {
    it('provisions center admin credentials and writes system_usernames, staff_memberships, users and tenant record', async () => {
      const result = await createOrUpdateCenterAdminCredentials(store, {
        tenantId: 'tenant-elmaher-001',
        tenantSlug: 'elmaher',
        adminUsername: 'elmaher_boss',
        adminPassword: 'Password123!',
        adminName: 'محمود التهامي',
        adminPhone: '01001234567',
        previousUsername: 'elmaher_admin',
      });

      expect(result.success).toBe(true);
      expect(result.username).toBe('elmaher_boss');

      // Verify system_usernames
      const userDoc = await store.getDocument('system_usernames/elmaher_boss');
      expect(userDoc.exists).toBe(true);
      if (userDoc.exists) {
        expect(userDoc.data.username).toBe('elmaher_boss');
        expect(userDoc.data.role).toBe('CENTER_ADMIN');
        expect(userDoc.data.tenantId).toBe('tenant-elmaher-001');
        expect(userDoc.data.tenantSlug).toBe('elmaher');
      }

      // Verify old username was deleted
      const oldDoc = await store.getDocument('system_usernames/elmaher_admin');
      expect(oldDoc.exists).toBe(false);

      // Verify staff_memberships
      const memberDoc = await store.getDocument(`staff_memberships/${result.uid}`);
      expect(memberDoc.exists).toBe(true);
      if (memberDoc.exists) {
        expect(memberDoc.data.role).toBe('CENTER_ADMIN');
        expect(memberDoc.data.tenantId).toBe('tenant-elmaher-001');
        expect(memberDoc.data.isActive).toBe(true);
      }

      // Verify tenants updated
      const tenantDoc = await store.getDocument('tenants/tenant-elmaher-001');
      expect(tenantDoc.exists).toBe(true);
      if (tenantDoc.exists) {
        expect(tenantDoc.data.adminUsername).toBe('elmaher_boss');
      }
    });

    it('rejects passwords shorter than 8 characters', async () => {
      await expect(
        createOrUpdateCenterAdminCredentials(store, {
          tenantId: 'tenant-elmaher-001',
          tenantSlug: 'elmaher',
          adminUsername: 'elmaher_boss',
          adminPassword: 'short',
        })
      ).rejects.toThrow('كلمة المرور يجب ألا تقل عن 8 أحرف');
    });

    it('prevents center from claiming a username already registered to another center', async () => {
      // Seed username belonging to tenant-rowad-002
      store.seed('system_usernames/rowad_admin', {
        username: 'rowad_admin',
        tenantId: 'tenant-rowad-002',
        role: 'CENTER_ADMIN',
      });

      await expect(
        createOrUpdateCenterAdminCredentials(store, {
          tenantId: 'tenant-elmaher-001',
          tenantSlug: 'elmaher',
          adminUsername: 'rowad_admin',
          adminPassword: 'Password123!',
        })
      ).rejects.toThrow('مستخدم بالفعل في مركز تعليمي آخر');
    });
  });
});

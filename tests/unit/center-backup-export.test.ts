import { describe, expect, it, vi } from 'vitest';
import {
  exportTenantBundle,
  saveTenantBackupSnapshot,
} from '@/lib/firebase/backup-service';
import type { ILessonScoreStore } from '@/lib/firebase/server';

describe('Feature 7: Full Center Export & Periodic Cloud Backup', () => {
  it('exports strictly tenant-isolated collections and creates cloud backup snapshots', async () => {
    const writtenDocs = new Map<string, Record<string, unknown>>();
    const mockStore = {
      queryCollection: vi.fn(async (col: string) => {
        if (col === 'center_students') {
          return [
            { id: 's1', data: { id: 's1', tenantId: 'tenant-1', fullName: 'طالب 1' } },
            { id: 's2', data: { id: 's2', tenantId: 'tenant-other', fullName: 'طالب سنتر آخر' } },
          ];
        }
        if (col === 'center_groups') {
          return [{ id: 'g1', data: { id: 'g1', tenantId: 'tenant-1', nameAr: 'مجموعة 1' } }];
        }
        return [];
      }),
      commit: vi.fn(async (writes: Array<{ type: string; documentPath: string; data?: Record<string, unknown> }>) => {
        for (const w of writes) {
          if (w.type === 'set' && w.data) writtenDocs.set(w.documentPath, w.data);
        }
      }),
    } as unknown as ILessonScoreStore;

    const bundle = await exportTenantBundle(mockStore, {
      id: 'tenant-1',
      slug: 'elmaher',
      nameAr: 'سنتر الماهر',
    });

    expect(bundle.counts.center_students).toBe(1);
    expect(bundle.collections.center_students[0].fullName).toBe('طالب 1');
    expect(bundle.counts.center_groups).toBe(1);

    const snap = await saveTenantBackupSnapshot({
      store: mockStore,
      tenant: { id: 'tenant-1', slug: 'elmaher', nameAr: 'سنتر الماهر' },
      actorUid: 'uid-admin',
      trigger: 'manual',
    });

    expect(snap.backupId).toMatch(/^bkp-/);
    expect(writtenDocs.has(`tenant_backups/tenant-1~${snap.backupId}`)).toBe(true);
  });
});

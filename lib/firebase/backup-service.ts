import { randomUUID } from 'crypto';
import type { ILessonScoreStore } from '@/lib/firebase/server';

export const BACKUP_COLLECTIONS = [
  'center_branches',
  'center_classrooms',
  'center_stages',
  'center_grades',
  'center_subjects',
  'center_students',
  'teacher_profiles',
  'center_groups',
  'center_enrollments',
  'center_sessions',
  'center_attendance',
  'center_invoices',
  'center_payments',
  'center_expenses',
  'center_cashier_shifts',
] as const;

export type BackupCollectionName = (typeof BACKUP_COLLECTIONS)[number];

export interface TenantBackupBundle {
  schemaVersion: '1.0';
  exportedAt: string;
  tenant: {
    id: string;
    slug: string;
    nameAr: string;
  };
  counts: Record<BackupCollectionName, number>;
  collections: Record<BackupCollectionName, Array<Record<string, unknown>>>;
}

export async function exportTenantBundle(
  store: ILessonScoreStore,
  tenant: { id: string; slug: string; nameAr: string }
): Promise<TenantBackupBundle> {
  const collections = {} as Record<BackupCollectionName, Array<Record<string, unknown>>>;
  const counts = {} as Record<BackupCollectionName, number>;

  await Promise.all(
    BACKUP_COLLECTIONS.map(async (colName) => {
      const rows = await store
        .queryCollection<Record<string, unknown>>(colName, [
          { fieldPath: 'tenantId', op: 'EQUAL', value: tenant.id },
        ])
        .catch(() => []);
      const cleaned = rows
        .map((r) => r.data)
        .filter((d) => d && d.tenantId === tenant.id);
      collections[colName] = cleaned;
      counts[colName] = cleaned.length;
    })
  );

  return {
    schemaVersion: '1.0',
    exportedAt: new Date().toISOString(),
    tenant,
    counts,
    collections,
  };
}

export async function saveTenantBackupSnapshot(params: {
  store: ILessonScoreStore;
  tenant: { id: string; slug: string; nameAr: string };
  actorUid: string;
  trigger: 'manual' | 'scheduled_cron';
}): Promise<{ backupId: string; createdAt: string; counts: Record<BackupCollectionName, number> }> {
  const bundle = await exportTenantBundle(params.store, params.tenant);
  const backupId = `bkp-${randomUUID().slice(0, 10)}`;
  const createdAt = bundle.exportedAt;

  await params.store.commit([
    {
      type: 'set',
      documentPath: `tenant_backups/${params.tenant.id}~${backupId}`,
      data: {
        id: backupId,
        tenantId: params.tenant.id,
        tenantSlug: params.tenant.slug,
        trigger: params.trigger,
        actorUid: params.actorUid,
        counts: bundle.counts,
        createdAt,
        bundleJson: JSON.stringify(bundle),
      },
    },
  ]);

  return { backupId, createdAt, counts: bundle.counts };
}

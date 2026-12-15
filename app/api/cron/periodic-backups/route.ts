import { NextRequest, NextResponse } from 'next/server';
import { createServerFirestoreStore } from '@/lib/firebase/server';
import { saveTenantBackupSnapshot } from '@/lib/firebase/backup-service';

export const dynamic = 'force-dynamic';

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const headerSecret = req.headers.get('x-cron-secret')?.trim();
  const authHeader = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  return headerSecret === secret || authHeader === secret;
}

export async function POST(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ message: 'Unauthorized cron trigger' }, { status: 401 });
  }

  const store = await createServerFirestoreStore({ callerIdToken: '', requireServiceAccount: true });
  const todayYmd = new Date().toISOString().slice(0, 10);

  const tenants = await store.queryCollection<{
    id: string;
    slug: string;
    nameAr?: string;
    isActive?: boolean;
  }>('tenants', [{ fieldPath: 'isActive', op: 'EQUAL', value: true }]);

  const backups: Array<{ tenantId: string; backupId: string }> = [];

  for (const row of tenants) {
    const t = row.data;
    if (!t?.id) continue;
    const dedupePath = `tenant_backup_runs/${t.id}_${todayYmd}`;
    const existing = await store.getDocument(dedupePath).catch(() => null);
    if (existing?.exists) continue;

    const snap = await saveTenantBackupSnapshot({
      store,
      tenant: { id: t.id, slug: t.slug || t.id, nameAr: t.nameAr || t.id },
      actorUid: 'system-cron',
      trigger: 'scheduled_cron',
    });

    await store
      .commit([
        {
          type: 'set',
          documentPath: dedupePath,
          data: { tenantId: t.id, date: todayYmd, backupId: snap.backupId, createdAt: snap.createdAt },
        },
      ])
      .catch(() => {});

    backups.push({ tenantId: t.id, backupId: snap.backupId });
  }

  return NextResponse.json({ ok: true, date: todayYmd, createdCount: backups.length, backups });
}

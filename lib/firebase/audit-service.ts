import type { ILessonScoreStore } from './server';

export type AuditAction =
  | 'OWNER_CENTER_ACCESS'
  | 'INVOICE_CREATE'
  | 'PAYMENT_COLLECT'
  | 'DISCOUNT_APPLY'
  | 'EXPENSE_CREATE'
  | 'SHIFT_CLOSE'
  | 'TEACHER_ADVANCE'
  | 'PAYROLL_UPDATE'
  | 'STUDENT_CREATE'
  | 'STUDENT_UPDATE'
  | 'STUDENT_DELETE'
  | 'TEACHER_CREATE'
  | 'TEACHER_UPDATE'
  | 'TEACHER_ARCHIVE'
  | 'PERMISSIONS_UPDATE'
  | 'CREDENTIALS_UPDATE';

export interface AuditLogEntry {
  id: string;
  tenantId: string;
  actorUid: string;
  actorRole: string;
  actorName?: string;
  action: AuditAction | string;
  targetType: string;
  targetId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  timestamp: string;
  userAgent: string;
}

export interface RecordAuditLogParams {
  tenantId: string;
  actorUid: string;
  actorRole: string;
  actorName?: string;
  action: AuditAction | string;
  targetType: string;
  targetId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  userAgent?: string;
}

function compactSnapshot(input?: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!input || typeof input !== 'object') return null;
  const out: Record<string, unknown> = {};
  const entries = Object.entries(input).slice(0, 12);
  for (const [key, val] of entries) {
    if (key === 'avatarData' || key === 'password' || key === 'idToken') continue;
    if (typeof val === 'string' && val.length > 160) {
      out[key] = `${val.slice(0, 157)}...`;
    } else {
      out[key] = val;
    }
  }
  return out;
}

export async function recordAuditLog(
  store: ILessonScoreStore,
  params: RecordAuditLogParams
): Promise<AuditLogEntry> {
  const id = `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const nowIso = new Date().toISOString();
  const cleanBefore = compactSnapshot(params.before);
  const cleanAfter = compactSnapshot(params.after);
  const entry: AuditLogEntry = {
    id,
    tenantId: params.tenantId,
    actorUid: params.actorUid,
    actorRole: params.actorRole,
    ...(params.actorName ? { actorName: params.actorName } : {}),
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    ...(cleanBefore ? { before: cleanBefore } : {}),
    ...(cleanAfter ? { after: cleanAfter } : {}),
    timestamp: nowIso,
    userAgent: (params.userAgent || 'unknown').slice(0, 500),
  };

  await store.commit([
    {
      type: 'set',
      documentPath: `audit_logs/${id}`,
      data: { ...entry },
      currentDocument: { exists: false },
      serverTimestamps: ['timestamp'],
    },
  ]);

  return entry;
}

export async function listAuditLogs(
  store: ILessonScoreStore,
  tenantId: string,
  filters?: {
    fromDate?: string;
    toDate?: string;
    actor?: string;
    action?: string;
  }
): Promise<AuditLogEntry[]> {
  const rows = await store.queryCollection<AuditLogEntry>('audit_logs', [
    { fieldPath: 'tenantId', op: 'EQUAL', value: tenantId },
  ]);

  let items = rows.map((row) => ({ ...row.data, id: row.data.id || row.id }));

  if (filters?.fromDate) {
    items = items.filter((item) => (item.timestamp || '').slice(0, 10) >= filters.fromDate!);
  }
  if (filters?.toDate) {
    items = items.filter((item) => (item.timestamp || '').slice(0, 10) <= filters.toDate!);
  }
  if (filters?.action && filters.action !== 'all') {
    items = items.filter((item) => item.action === filters.action);
  }
  if (filters?.actor) {
    const q = filters.actor.trim().toLowerCase();
    items = items.filter(
      (item) =>
        item.actorUid.toLowerCase().includes(q) ||
        (item.actorName || '').toLowerCase().includes(q) ||
        item.actorRole.toLowerCase().includes(q)
    );
  }

  return items.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
}

export interface OfflineAttendanceScanItem {
  idempotencyKey: string;
  tenantId: string;
  centerSlug: string;
  sessionId: string;
  studentCodeOrBarcode: string;
  verificationMethod: 'barcode' | 'qr' | 'manual';
  queuedAt: string;
  attempts: number;
  lastError?: string;
}

const DB_NAME = 'yc_offline_attendance_v1';
const STORE_NAME = 'pending_scans';
const DB_VERSION = 1;

// In-memory fallback for environments where indexedDB is unavailable (e.g. Vitest Node)
const memoryQueue = new Map<string, OfflineAttendanceScanItem>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'idempotencyKey' });
        store.createIndex('tenantId', 'tenantId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

export function createScanIdempotencyKey(
  tenantId: string,
  sessionId: string,
  code: string
): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `scan_${tenantId}_${sessionId}_${code.trim()}_${rand}`;
}

export async function listOfflineScans(tenantId?: string): Promise<OfflineAttendanceScanItem[]> {
  if (!hasIndexedDb()) {
    const all = Array.from(memoryQueue.values());
    return (tenantId ? all.filter((i) => i.tenantId === tenantId) : all).sort((a, b) =>
      a.queuedAt.localeCompare(b.queuedAt)
    );
  }

  const db = await openQueueDb();
  try {
    return await new Promise<OfflineAttendanceScanItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as OfflineAttendanceScanItem[]) || [];
        const filtered = tenantId ? items.filter((i) => i.tenantId === tenantId) : items;
        resolve(filtered.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt)));
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read offline queue'));
    });
  } finally {
    db.close();
  }
}

export async function enqueueOfflineScan(
  input: Omit<OfflineAttendanceScanItem, 'idempotencyKey' | 'queuedAt' | 'attempts'> & {
    idempotencyKey?: string;
  }
): Promise<{ item: OfflineAttendanceScanItem; alreadyQueued: boolean }> {
  const existing = await listOfflineScans(input.tenantId);
  const normalizedCode = input.studentCodeOrBarcode.trim().toLowerCase();
  const duplicate = existing.find(
    (entry) =>
      entry.sessionId === input.sessionId &&
      entry.studentCodeOrBarcode.trim().toLowerCase() === normalizedCode
  );
  if (duplicate) {
    return { item: duplicate, alreadyQueued: true };
  }

  const item: OfflineAttendanceScanItem = {
    idempotencyKey:
      input.idempotencyKey ||
      createScanIdempotencyKey(input.tenantId, input.sessionId, input.studentCodeOrBarcode),
    tenantId: input.tenantId,
    centerSlug: input.centerSlug,
    sessionId: input.sessionId,
    studentCodeOrBarcode: input.studentCodeOrBarcode.trim(),
    verificationMethod: input.verificationMethod,
    queuedAt: new Date().toISOString(),
    attempts: 0,
  };

  if (!hasIndexedDb()) {
    memoryQueue.set(item.idempotencyKey, item);
    return { item, alreadyQueued: false };
  }

  const db = await openQueueDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to enqueue offline scan'));
    });
    return { item, alreadyQueued: false };
  } finally {
    db.close();
  }
}

export async function removeOfflineScan(idempotencyKey: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryQueue.delete(idempotencyKey);
    return;
  }

  const db = await openQueueDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(idempotencyKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete offline scan'));
    });
  } finally {
    db.close();
  }
}

async function updateOfflineScanAttempt(item: OfflineAttendanceScanItem, lastError: string): Promise<void> {
  const updated: OfflineAttendanceScanItem = {
    ...item,
    attempts: item.attempts + 1,
    lastError,
  };
  if (!hasIndexedDb()) {
    memoryQueue.set(item.idempotencyKey, updated);
    return;
  }
  const db = await openQueueDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function clearOfflineScans(): Promise<void> {
  if (!hasIndexedDb()) {
    memoryQueue.clear();
    return;
  }
  const db = await openQueueDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('offline')
  );
}

export async function flushOfflineScans(params: {
  tenantId: string;
  centerSlug: string;
  idToken?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ synced: number; failed: number; remaining: number }> {
  const items = await listOfflineScans(params.tenantId);
  if (items.length === 0) {
    return { synced: 0, failed: 0, remaining: 0 };
  }

  const doFetch = params.fetchImpl ?? fetch;
  let synced = 0;
  let failed = 0;

  for (const item of items) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (params.idToken) {
        headers.Authorization = `Bearer ${params.idToken}`;
      }
      const res = await doFetch(`/api/center/${item.centerSlug}/attendance/scan`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: item.sessionId,
          studentCodeOrBarcode: item.studentCodeOrBarcode,
          verificationMethod: item.verificationMethod,
          idempotencyKey: item.idempotencyKey,
        }),
      });

      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 429)) {
        // Synced (or permanent client error like student not found / session closed — don't loop forever)
        await removeOfflineScan(item.idempotencyKey);
        if (res.ok) synced += 1;
        else failed += 1;
      } else {
        failed += 1;
        await updateOfflineScanAttempt(item, `HTTP ${res.status}`);
      }
    } catch (err) {
      failed += 1;
      await updateOfflineScanAttempt(
        item,
        err instanceof Error ? err.message : 'Network error'
      );
      if (typeof navigator !== 'undefined' && !navigator.onLine) break;
    }
  }

  const remaining = (await listOfflineScans(params.tenantId)).length;
  return { synced, failed, remaining };
}

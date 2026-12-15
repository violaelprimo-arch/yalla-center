import { readFileSync } from 'fs';
import { resolve } from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearOfflineScans,
  enqueueOfflineScan,
  flushOfflineScans,
  listOfflineScans,
} from '@/lib/attendance/offline-queue';

describe('PWA Manifest, Safe Service Worker & Offline Attendance Queue', () => {
  beforeEach(async () => {
    await clearOfflineScans();
  });

  it('configures manifest.json with Arabic name, dir=rtl, and icons', () => {
    const manifestRaw = readFileSync(resolve(process.cwd(), 'public/manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw) as {
      name: string;
      short_name: string;
      dir: string;
      lang: string;
      icons: Array<{ src: string; sizes: string }>;
    };
    expect(manifest.name).toContain('يلا سنتر');
    expect(manifest.dir).toBe('rtl');
    expect(manifest.lang).toBe('ar');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);
  });

  it('restricts Service Worker caching strictly to UI assets and never /api/ or portal HTML', () => {
    const sw = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8');
    expect(sw).toContain("if (pathname.startsWith('/api/')) return false;");
    expect(sw).toContain("STATIC_ASSET_PREFIXES = ['/_next/static/', '/brand/']");
    expect(sw).not.toContain('firestore.googleapis.com');
  });

  it('queues offline scans without duplicates and syncs with idempotencyKey when online', async () => {
    const first = await enqueueOfflineScan({
      tenantId: 'tenant-1',
      centerSlug: 'elmaher',
      sessionId: 'sess-1',
      studentCodeOrBarcode: 'STD-101',
      verificationMethod: 'barcode',
    });
    expect(first.alreadyQueued).toBe(false);
    expect(first.item.idempotencyKey).toContain('scan_tenant-1_sess-1_STD-101_');

    // Duplicate scan for same session & student in offline queue must be deduplicated
    const dup = await enqueueOfflineScan({
      tenantId: 'tenant-1',
      centerSlug: 'elmaher',
      sessionId: 'sess-1',
      studentCodeOrBarcode: 'std-101',
      verificationMethod: 'qr',
    });
    expect(dup.alreadyQueued).toBe(true);
    expect((await listOfflineScans('tenant-1')).length).toBe(1);

    // Network failure keeps item in queue
    const failingFetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const failedResult = await flushOfflineScans({
      tenantId: 'tenant-1',
      centerSlug: 'elmaher',
      idToken: 'tok',
      fetchImpl: failingFetch,
    });
    expect(failedResult.remaining).toBe(1);

    // Online sync sends idempotencyKey and clears queue
    const okFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as { idempotencyKey?: string };
      expect(body.idempotencyKey).toBe(first.item.idempotencyKey);
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }) as unknown as typeof fetch;
    const okResult = await flushOfflineScans({
      tenantId: 'tenant-1',
      centerSlug: 'elmaher',
      idToken: 'tok',
      fetchImpl: okFetch,
    });
    expect(okResult.synced).toBe(1);
    expect(okResult.remaining).toBe(0);
  });
});

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { masterDataStorageKey } from '@/lib/dal/master-data';
import { demoTeacherKey, readDemoTeacherProfiles, writeDemoTeacherProfile } from '@/lib/teachers/client';
import { attachDemoOperations } from '@/lib/dal/demo-operations';
import { MockDataProvider } from '@/lib/dal/mock-data';
import { clearAllClientSessionCaches } from '@/lib/firebase/client';

describe('Client Privacy, Demo Namespace Isolation & Cache Wipe', () => {
  const originalMode = process.env.DATA_PROVIDER_MODE;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    process.env.DATA_PROVIDER_MODE = originalMode;
    (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('uses isolated yc-demo: namespaces for demo storage keys', () => {
    expect(masterDataStorageKey('tenant-elmaher-001')).toBe('yc-demo:master-data-v1:tenant-elmaher-001');
    expect(demoTeacherKey('tenant-elmaher-001')).toBe('yc-demo:teachers-v1:tenant-elmaher-001');
  });

  it('blocks attachDemoOperations and demo teacher writes in production mode', () => {
    process.env.DATA_PROVIDER_MODE = 'production';
    const provider = new MockDataProvider({ useOperationalFixtures: false });
    const setSpy = vi.spyOn(window.localStorage, 'setItem');

    attachDemoOperations(provider, window.localStorage);
    expect(setSpy).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('yc-demo-operations-v1')).toBeNull();
    expect(window.localStorage.getItem('yc-demo:operations-v1')).toBeNull();

    expect(readDemoTeacherProfiles('tenant-elmaher-001')).toEqual([]);
    expect(() =>
      writeDemoTeacherProfile({
        id: 't-1',
        tenantId: 'tenant-elmaher-001',
        fullName: 'أستاذ تجريبي',
        phone: '01000000000',
        phone2: '',
        avatarData: null,
        contracts: [],
        subjectIds: [],
        login: null,
        permissions: [],
        tabs: [],
        active: true,
        version: 1,
        updatedAt: new Date().toISOString(),
      })
    ).toThrow('التخزين المحلي غير متاح في بيئة الإنتاج');
  });

  it('wipes all yc-* and yc_* keys on clearAllClientSessionCaches while preserving yalla-theme', async () => {
    window.localStorage.setItem('yalla-theme', 'dark');
    window.localStorage.setItem('yc-teachers-v1:tenant-elmaher-001', '[{"phone":"0100"}]');
    window.localStorage.setItem('yc-demo-operations-v1', '{"invoices":[1]}');
    window.localStorage.setItem('yc-master-data-v1:tenant-elmaher-001', '{}');
    window.localStorage.setItem('yc-center-groups-v1:tenant-elmaher-001', '[]');
    window.sessionStorage.setItem('yc_id_token', 'secret-token');
    window.sessionStorage.setItem('yc_shared_device', '1');

    await clearAllClientSessionCaches();

    expect(window.localStorage.getItem('yalla-theme')).toBe('dark');
    expect(window.localStorage.getItem('yc-teachers-v1:tenant-elmaher-001')).toBeNull();
    expect(window.localStorage.getItem('yc-demo-operations-v1')).toBeNull();
    expect(window.localStorage.getItem('yc-master-data-v1:tenant-elmaher-001')).toBeNull();
    expect(window.localStorage.getItem('yc-center-groups-v1:tenant-elmaher-001')).toBeNull();
    expect(window.sessionStorage.getItem('yc_id_token')).toBeNull();
    expect(window.sessionStorage.getItem('yc_shared_device')).toBeNull();
  });
});

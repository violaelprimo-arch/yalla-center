import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useMasterDataCatalog, masterDataStorageKey } from '@/lib/dal/master-data-client';
import type { Tenant } from '@/lib/dal/types';

vi.mock('@/lib/firebase/client', () => ({
  useFirebaseAuthSession: () => ({ configured: true, loading: false, idToken: 'fixture', user: {uid: 'qa'} }),
  getFreshFirebaseIdToken: async () => 'fixture',
}));

it('refreshes only the saved center in sibling tabs without storing the records', async () => {
  const tenant = { id: 'qa-a', slug: 'qa-a' } as Tenant;
  const key = masterDataStorageKey(tenant.id) + ':cloud-revision';
  const fetchMock = vi.fn(async () => Response.json({
    success: true, canEdit: true, data: {branches: [], stages: [], subjects: []}
  }));
  vi.stubGlobal('fetch', fetchMock);
  const view = renderHook(() => useMasterDataCatalog(tenant, true));
  try {
    await waitFor(() => expect(view.result.current.canEdit).toBe(true));
    await act(async () => view.result.current.save({action:'saveStage',stage:{nameAr:'QA stage'}}));
    expect(localStorage.getItem(key)).toBeTruthy();
    expect(localStorage.getItem(key)).not.toContain('QA stage');
    const calls = fetchMock.mock.calls.length;
    act(() => { window.dispatchEvent(new StorageEvent('storage', {key: key + '-other'})); });
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', {key})); });
    expect(fetchMock).toHaveBeenCalledTimes(calls + 1);
  } finally {
    view.unmount();
    localStorage.removeItem(key);
    vi.unstubAllGlobals();
  }
});

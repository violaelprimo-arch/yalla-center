'use client';

import React, { createContext, useContext, useState, useMemo, useEffect, useRef } from 'react';
import { Tenant, Branch, User, UserRole } from '@/lib/dal/types';
import { useMasterDataCatalog } from '@/lib/dal/master-data-client';
import { useCenterGroups } from '@/lib/timetable/group-client';
import { getDataProvider } from '@/lib/dal/factory';
import { MockDataProvider } from '@/lib/dal/mock-data';
import {
  clearAllClientSessionCaches,
  setupSharedDeviceIdleWatcher,
  useFirebaseAuthSession,
} from '@/lib/firebase/client';

export interface TenantContextType {
  tenant: Tenant;
  branches: Branch[];
  masterData: ReturnType<typeof useMasterDataCatalog>;
  groupData: ReturnType<typeof useCenterGroups>;
  activeBranch: Branch | null;
  activeBranchId: string | null;
  setActiveBranchId: (id: string | null) => void;
  currentUser: User;
  currentRole: UserRole;
  setCurrentUser: (user: User) => void;
  switchRole: (role: UserRole) => void;
  availableUsers: User[];
  isOwnerMode: boolean;
}

const TenantContext = createContext<TenantContextType | null>(null);

export interface TenantProviderProps {
  children: React.ReactNode;
  tenant: Tenant;
  branches: Branch[];
  initialUsers: User[];
}

export function TenantProvider({
  children,
  tenant,
  branches,
  initialUsers,
}: TenantProviderProps) {
  const isTestEnv = process.env.NODE_ENV === 'test';
  const [preferredBranchId, setActiveBranchId] = useState<string | null>(null);

  const [savedUsers, setSavedUsers] = useState<User[]>();
  const availableUsers = savedUsers ?? initialUsers;

  // Never grant CENTER_ADMIN by default in production; start unprivileged until /api/auth/me verifies Firestore membership.
  const defaultInitialUser = useMemo<User>(() => {
    if (isTestEnv) {
      return (
        initialUsers.find((u) => u.role === 'CENTER_ADMIN') ||
        initialUsers[0] || {
          id: 'user-admin-default',
          tenantId: tenant?.id || '',
          role: 'CENTER_ADMIN' as UserRole,
          fullName: 'مدير السنتر (اختبار)',
          balanceDue: 0,
          isActive: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
      );
    }
    return {
      id: 'unverified-session',
      tenantId: tenant?.id || '',
      role: 'STUDENT' as UserRole,
      fullName: 'جارٍ التحقق من الجلسة...',
      balanceDue: 0,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [initialUsers, isTestEnv, tenant?.id]);

  const [currentUser, setCurrentUser] = useState<User>(defaultInitialUser);
  const [isOwnerMode, setIsOwnerMode] = useState<boolean>(false);
  const authSession = useFirebaseAuthSession();
  const lastAuthUidRef = useRef<string | null>(null);
  const lastAuthTokenRef = useRef<string | null>(null);
  const lastTenantIdRef = useRef<string | null>(tenant?.id || null);

  // Clear yc-* caches and Firestore cache when switching center
  useEffect(() => {
    if (lastTenantIdRef.current && tenant?.id && lastTenantIdRef.current !== tenant.id) {
      lastTenantIdRef.current = tenant.id;
      void clearAllClientSessionCaches({ preserveSharedFlag: true });
    } else if (tenant?.id) {
      lastTenantIdRef.current = tenant.id;
    }
  }, [tenant?.id]);

  // Shared-device idle auto-logout watcher (e.g. reception terminals)
  useEffect(() => {
    if (isTestEnv) return;
    return setupSharedDeviceIdleWatcher();
  }, [isTestEnv, authSession.idToken]);

  // Reset on sign-out or UID switch, and synchronize live verified profile & role from /api/auth/me
  useEffect(() => {
    if (!authSession.user && !authSession.idToken) {
      if (!authSession.loading && !isTestEnv) {
        lastAuthUidRef.current = null;
        lastAuthTokenRef.current = null;
        setIsOwnerMode(false);
        setCurrentUser(defaultInitialUser);
      }
      return;
    }

    if (!authSession.idToken) {
      return;
    }

    const nextUid = authSession.user?.uid || null;
    const uidChanged =
      Boolean(lastAuthUidRef.current && nextUid && lastAuthUidRef.current !== nextUid);
    const tokenSwitchedWithoutUid =
      Boolean(
        !nextUid &&
          lastAuthTokenRef.current &&
          lastAuthTokenRef.current !== authSession.idToken
      );

    if (uidChanged || tokenSwitchedWithoutUid) {
      void clearAllClientSessionCaches({ preserveSharedFlag: true });
      setIsOwnerMode(false);
      setCurrentUser(defaultInitialUser);
    }

    lastAuthUidRef.current = nextUid;
    lastAuthTokenRef.current = authSession.idToken;

    let active = true;

    fetch('/api/auth/me', {
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${authSession.idToken}`,
      },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.authenticated || !data.user) return;
        const verifiedRole = data.user.role as UserRole;
        setIsOwnerMode(verifiedRole === 'PLATFORM_OWNER');
        setCurrentUser((prev) => ({
          ...prev,
          id: data.user.uid,
          tenantId: data.user.tenantId || tenant.id,
          role: verifiedRole,
          fullName: data.user.displayName || prev.fullName,
          email: data.user.email || undefined,
          username: data.user.username || undefined,
          phone: data.user.phone || undefined,
          studentCode: data.user.studentCode || undefined,
        }));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [authSession.loading, authSession.user, authSession.idToken, defaultInitialUser, isTestEnv, tenant.id]);

  const masterData = useMasterDataCatalog(
    tenant,
    currentUser.role === 'CENTER_ADMIN' || currentUser.role === 'PLATFORM_OWNER'
  );
  const groupData = useCenterGroups(tenant, masterData.data, masterData.auth, currentUser.role);

  React.useEffect(() => {
    if (!masterData.demo || !isTestEnv) return;
    let active = true;
    getDataProvider()
      .getUsers(tenant.id)
      .then((users) => {
        if (!active) return;
        setSavedUsers(users);
        setCurrentUser((user) => users.find((saved) => saved.id === user.id) ?? user);
      });
    return () => {
      active = false;
    };
  }, [isTestEnv, masterData.demo, tenant.id]);

  React.useEffect(() => {
    if (!masterData.ready) return;
    const dal = getDataProvider();
    if (dal instanceof MockDataProvider) {
      dal.setMasterData(tenant.id, masterData.data);
    }
  }, [masterData.ready, masterData.data, tenant.id]);

  const currentBranches = masterData.ready || !masterData.demo ? masterData.data.branches : branches;

  const activeBranch =
    currentBranches.find((branch) => branch.id === preferredBranchId) ?? currentBranches[0] ?? null;

  const switchRole = (role: UserRole) => {
    // Role switching is strictly limited to isolated test suites; never permitted in production.
    if (!isTestEnv) {
      return;
    }

    const syncCookies = (targetUser: User) => {
      if (typeof document !== 'undefined') {
        document.cookie = `yc_role=${targetUser.role}; path=/; max-age=86400; SameSite=Lax`;
        document.cookie = `yc_user_id=${targetUser.id}; path=/; max-age=86400; SameSite=Lax`;
        document.cookie = `yc_tenant=${tenant.slug}; path=/; max-age=86400; SameSite=Lax`;
      }
    };

    if (role === 'PLATFORM_OWNER') {
      setIsOwnerMode(true);
      const ownerUser: User = {
        id: 'user-owner-001',
        role: 'PLATFORM_OWNER',
        fullName: 'مالك المنصة (اختبار)',
        email: 'owner@yallacenter.com',
        balanceDue: 0,
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setCurrentUser(ownerUser);
      syncCookies(ownerUser);
      return;
    }

    setIsOwnerMode(false);
    const foundUser = availableUsers.find((u) => u.role === role);
    if (foundUser) {
      setCurrentUser(foundUser);
      syncCookies(foundUser);
    } else {
      const synthUser: User = {
        id: `demo-${role.toLowerCase()}`,
        tenantId: tenant.id,
        role,
        fullName: `مستخدم (${role})`,
        balanceDue: 0,
        isActive: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setCurrentUser(synthUser);
      syncCookies(synthUser);
    }
  };

  return (
    <TenantContext.Provider
      value={{
        tenant,
        branches: currentBranches,
        masterData,
        groupData,
        activeBranch,
        activeBranchId: activeBranch?.id ?? null,
        setActiveBranchId,
        currentUser,
        currentRole: currentUser.role,
        setCurrentUser,
        switchRole,
        availableUsers,
        isOwnerMode,
      }}
    >
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant() {
  const context = useContext(TenantContext);
  if (!context) {
    throw new Error('useTenant must be used within a TenantProvider');
  }
  return context;
}

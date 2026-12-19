'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  onIdTokenChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  sendPasswordResetEmail,
  type Auth,
  type User as FirebaseUser,
} from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { LessonExamRecord, LessonGradeRecord } from '@/lib/attendance/lesson-scores';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  measurementId?: string;
  vapidKey?: string;
}

export const DEFAULT_FIREBASE_WEB_CONFIG: FirebaseWebConfig = {
  apiKey: 'AIzaSyCcKNXipMYZlwaZRYFKYqEFZnAxo1lwsB4',
  authDomain: 'yalla-center.firebaseapp.com',
  projectId: 'yalla-center',
  storageBucket: 'yalla-center.firebasestorage.app',
  messagingSenderId: '876735697299',
  appId: '1:876735697299:web:31eff284bfe9d6c8771866',
  measurementId: 'G-2VCJL9XHT3',
  vapidKey: 'BMWN50P7wQrPxs_lmdMCchy0hbpupsLtyG2wPaljzrMyJz-BT5ORotoR99nLqOgMUdBXkT8nF1d9k-7QtVGEmVM',
};

export function getFirebaseWebConfig(): FirebaseWebConfig | null {
  if (process.env.NODE_ENV === 'test' && !process.env.NEXT_PUBLIC_FIREBASE_API_KEY) {
    return null;
  }

  let stored: Partial<FirebaseWebConfig> = {};
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem('yc-firebase-web-config');
      if (raw) stored = JSON.parse(raw);
    } catch {}
  }

  const rawEnvApiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (rawEnvApiKey === '') {
    return null;
  }

  const apiKey = (
    rawEnvApiKey ||
    stored.apiKey ||
    DEFAULT_FIREBASE_WEB_CONFIG.apiKey
  ).trim();
  const authDomain = (
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
    stored.authDomain ||
    DEFAULT_FIREBASE_WEB_CONFIG.authDomain
  ).trim();
  const projectId = (
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    stored.projectId ||
    DEFAULT_FIREBASE_WEB_CONFIG.projectId
  ).trim();
  const appId = (
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
    stored.appId ||
    DEFAULT_FIREBASE_WEB_CONFIG.appId
  ).trim();

  if (!apiKey || !authDomain || !projectId || !appId) {
    return null;
  }

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket: (
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
      stored.storageBucket ||
      DEFAULT_FIREBASE_WEB_CONFIG.storageBucket
    )?.trim(),
    messagingSenderId: (
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ||
      stored.messagingSenderId ||
      DEFAULT_FIREBASE_WEB_CONFIG.messagingSenderId
    )?.trim(),
    appId,
    measurementId: (
      process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID ||
      DEFAULT_FIREBASE_WEB_CONFIG.measurementId
    )?.trim(),
    vapidKey: (
      process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY ||
      DEFAULT_FIREBASE_WEB_CONFIG.vapidKey
    )?.trim(),
  };
}

export function saveFirebaseWebConfig(config: { apiKey: string; appId: string; authDomain?: string; projectId?: string }) {
  if (typeof window === 'undefined') return;
  const current = {
    apiKey: config.apiKey.trim(),
    appId: config.appId.trim(),
    authDomain: (config.authDomain || 'yalla-center.firebaseapp.com').trim(),
    projectId: (config.projectId || 'yalla-center').trim(),
  };
  localStorage.setItem('yc-firebase-web-config', JSON.stringify(current));
  cachedApp = null;
  cachedAuth = null;
  cachedDb = null;
}

export function hasFirebaseWebConfig(): boolean {
  return getFirebaseWebConfig() !== null;
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getFirebaseClientServices(): {
  app: FirebaseApp;
  auth: Auth;
  db?: Firestore;
} | null {
  if (typeof window === 'undefined') return null;
  const config = getFirebaseWebConfig();
  if (!config) return null;

  try {
    const app = cachedApp ?? (getApps().length > 0 ? getApp() : initializeApp(config));
    const auth = cachedAuth ?? getAuth(app);
    cachedApp = app;
    cachedAuth = auth;
    return { app, auth, db: cachedDb ?? undefined };
  } catch {
    return null;
  }
}

const persistenceReadyMap = new WeakMap<Auth, Promise<void>>();
let lastSyncedCookieToken = '';
let inFlightCookieSync: Promise<{ ok: boolean }> | null = null;
let inFlightCookieSyncToken = '';

export function ensureFirebasePersistence(auth: Auth): Promise<void> {
  const existing = persistenceReadyMap.get(auth);
  if (existing) return existing;
  const promise = (async () => {
    try {
      await setPersistence(auth, indexedDBLocalPersistence);
    } catch {
      try {
        await setPersistence(auth, browserLocalPersistence);
      } catch {
        // Ignore in locked-down/private contexts; Firebase falls back to memory persistence.
      }
    }
  })();
  persistenceReadyMap.set(auth, promise);
  return promise;
}

export function decodeFirebaseJwtExp(idToken: string | null): number | null {
  if (!idToken) return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (base64.length % 4)) % 4;
    const padded = `${base64}${'='.repeat(padLen)}`;
    const jsonText =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonText) as { exp?: unknown };
    return typeof parsed.exp === 'number' ? parsed.exp : null;
  } catch {
    return null;
  }
}

function isTokenExpiringSoon(idToken: string | null, bufferSeconds = 180): boolean {
  if (!idToken) return true;
  const exp = decodeFirebaseJwtExp(idToken);
  if (!exp) return false;
  return exp <= Math.floor(Date.now() / 1000) + bufferSeconds;
}

export async function syncServerAuthSession(idToken: string): Promise<{ ok: boolean }> {
  if (typeof window === 'undefined' || !idToken || process.env.NODE_ENV === 'test') {
    return { ok: true };
  }
  if (lastSyncedCookieToken === idToken) {
    return { ok: true };
  }
  if (inFlightCookieSync && inFlightCookieSyncToken === idToken) {
    return inFlightCookieSync;
  }
  inFlightCookieSyncToken = idToken;
  inFlightCookieSync = fetch('/api/auth/session', {
    signal: AbortSignal.timeout(10000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ idToken }),
  })
    .then((res) => {
      if (res.ok) {
        lastSyncedCookieToken = idToken;
      }
      return { ok: res.ok };
    })
    .catch(() => ({ ok: false }))
    .finally(() => {
      if (inFlightCookieSyncToken === idToken) {
        inFlightCookieSync = null;
        inFlightCookieSyncToken = '';
      }
    });
  return inFlightCookieSync;
}

export async function signInFirebaseStaff(email: string, password: string): Promise<{
  user: FirebaseUser;
  idToken: string;
}> {
  const services = getFirebaseClientServices();
  if (!services) {
    throw new Error('إعدادات Firebase Web غير مكتملة في البيئة الحالية');
  }
  await ensureFirebasePersistence(services.auth);
  const credential = await signInWithEmailAndPassword(services.auth, email.trim(), password);
  const idToken = await credential.user.getIdToken();
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem('yc_id_token', idToken);
    } catch {}
  }
  await syncServerAuthSession(idToken);
  setSharedAuthSnapshot({
    loading: false,
    user: credential.user,
    idToken,
    error: null,
  });
  broadcastAuthEvent({ type: 'TOKEN_UPDATED', idToken });
  return { user: credential.user, idToken };
}

export async function signInFirebaseGoogle(): Promise<void> {
  const services = getFirebaseClientServices();
  if (!services) throw new Error('إعدادات Firebase Web غير مكتملة');
  await ensureFirebasePersistence(services.auth);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(services.auth, provider);
  const idToken = await credential.user.getIdToken();
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem('yc_id_token', idToken);
    } catch {}
  }
  await syncServerAuthSession(idToken);
  setSharedAuthSnapshot({
    loading: false,
    user: credential.user,
    idToken,
    error: null,
  });
  broadcastAuthEvent({ type: 'TOKEN_UPDATED', idToken });
}

export async function signOutFirebaseStaff(): Promise<void> {
  lastSyncedCookieToken = '';
  clearRefreshTimer();
  broadcastAuthEvent({ type: 'SIGNED_OUT' });
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.removeItem('yc_id_token');
      document.cookie = 'yc_token=; path=/; max-age=0; SameSite=Lax';
      document.cookie = 'yc_role=; path=/; max-age=0; SameSite=Lax';
      document.cookie = 'yc_tenant=; path=/; max-age=0; SameSite=Lax';
      document.cookie = 'yc_user_id=; path=/; max-age=0; SameSite=Lax';
      await fetch('/api/auth/logout', { signal: AbortSignal.timeout(10000), method: 'POST', credentials: 'same-origin' }).catch(() => {});
    } catch {}
  }
  const services = getFirebaseClientServices();
  setSharedAuthSnapshot({ loading: false, user: null, idToken: null, error: null });
  if (!services) return;
  await signOut(services.auth);
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  const services = getFirebaseClientServices();
  if (!services) {
    throw new Error('خدمة المصادقة السحابية غير متوفرة');
  }
  await sendPasswordResetEmail(services.auth, email.trim());
}

export function getStoredFallbackToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const sessionToken = sessionStorage.getItem('yc_id_token');
    if (sessionToken) return sessionToken.trim();
    const cookieMatch = document.cookie.match(/(?:^|;\s*)yc_token=([^;]+)/);
    if (cookieMatch && cookieMatch[1]) return decodeURIComponent(cookieMatch[1]).trim();
  } catch {}
  return null;
}

export async function getFreshFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const services = getFirebaseClientServices();
  if (services) {
    await ensureFirebasePersistence(services.auth);
    if (typeof services.auth.authStateReady === 'function') {
      await services.auth.authStateReady().catch(() => {});
    }
    const currentUser = services.auth.currentUser;
    if (currentUser) {
      const shouldForce = forceRefresh || (!!authSnapshot.idToken && isTokenExpiringSoon(authSnapshot.idToken, 180));
      const token = await currentUser.getIdToken(shouldForce);
      if (typeof window !== 'undefined') {
        try {
          sessionStorage.setItem('yc_id_token', token);
        } catch {}
      }
      if (token !== authSnapshot.idToken) {
        setSharedAuthSnapshot({ loading: false, user: currentUser, idToken: token, error: null });
        void syncServerAuthSession(token);
      }
      return token;
    }
  }
  return getStoredFallbackToken();
}

async function fetchPortal(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  const method = (init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  // Never replay a write or override an explicit cancellation policy.
  if (init.signal || input instanceof Request || !['GET', 'HEAD'].includes(method)) {
    return fetch(input, init);
  }
  try {
    return await fetch(input, { ...init, signal: AbortSignal.timeout(20000) });
  } catch (err) {
    if (!(err instanceof TypeError || (err instanceof Error && err.name === 'TimeoutError')) ||
        (typeof navigator !== 'undefined' && navigator.onLine === false)) throw err;
    return fetch(input, { ...init, signal: AbortSignal.timeout(20000) });
  }
}

export async function authorizedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const buildHeaders = (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return headers;
  };

  let token = await getFreshFirebaseIdToken(false);
  let res = await fetchPortal(input, { ...init, headers: buildHeaders(token), credentials: 'same-origin' });
  if (res.status === 401) {
    const refreshed = await getFreshFirebaseIdToken(true);
    if (refreshed && refreshed !== token) {
      const retryHeaders = new Headers(init.headers);
      retryHeaders.set('Authorization', `Bearer ${refreshed}`);
      res = await fetchPortal(input, { ...init, headers: retryHeaders, credentials: 'same-origin' });
    }
  }
  return res;
}

export function emitCenterDataSync(kind: string): void {
  if (typeof window === 'undefined' || process.env.NODE_ENV === 'test') return;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('yc_center_sync');
      ch.postMessage({ kind, at: Date.now() });
      ch.close();
    }
  } catch {}
}

export interface FirebaseAuthSessionState {
  configured: boolean;
  loading: boolean;
  user: FirebaseUser | null;
  idToken: string | null;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

interface InternalAuthSnapshot {
  configured: boolean;
  loading: boolean;
  user: FirebaseUser | null;
  idToken: string | null;
  error: string | null;
}

const SERVER_SNAPSHOT: InternalAuthSnapshot = {
  configured: false,
  loading: true,
  user: null,
  idToken: null,
  error: null,
};

let authSnapshot: InternalAuthSnapshot = {
  configured: false,
  loading: true,
  user: null,
  idToken: null,
  error: null,
};

const authListeners = new Set<() => void>();
let coordinatorInitialized = false;
let proactiveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let authChannel: BroadcastChannel | null = null;

function clearRefreshTimer() {
  if (proactiveRefreshTimer) {
    clearTimeout(proactiveRefreshTimer);
    proactiveRefreshTimer = null;
  }
}

function broadcastAuthEvent(event: { type: 'TOKEN_UPDATED'; idToken: string } | { type: 'SIGNED_OUT' }) {
  if (typeof window === 'undefined' || process.env.NODE_ENV === 'test') return;
  try {
    authChannel?.postMessage(event);
  } catch {}
}

function scheduleProactiveRefresh(idToken: string | null) {
  clearRefreshTimer();
  if (typeof window === 'undefined' || process.env.NODE_ENV === 'test' || !idToken) return;
  const exp = decodeFirebaseJwtExp(idToken);
  if (!exp) return;
  const refreshLeadMs = Math.max(30_000, (exp - Math.floor(Date.now() / 1000) - 300) * 1000);
  proactiveRefreshTimer = setTimeout(() => {
    void getFreshFirebaseIdToken(true).catch(() => {});
  }, Math.min(refreshLeadMs, 50 * 60 * 1000));
}

function setSharedAuthSnapshot(partial: Partial<InternalAuthSnapshot>) {
  authSnapshot = {
    ...authSnapshot,
    ...partial,
  };
  scheduleProactiveRefresh(authSnapshot.idToken);
  for (const listener of authListeners) {
    listener();
  }
}

function initAuthCoordinator() {
  if (coordinatorInitialized || typeof window === 'undefined') return;
  coordinatorInitialized = true;

  const configured = hasFirebaseWebConfig();
  const services = getFirebaseClientServices();
  if (!services) {
    authSnapshot = { configured, loading: false, user: null, idToken: null, error: null };
    return;
  }

  const fallbackToken = getStoredFallbackToken();
  authSnapshot = {
    configured: true,
    loading: true,
    user: services.auth.currentUser,
    idToken: fallbackToken,
    error: null,
  };

  if (typeof BroadcastChannel !== 'undefined' && process.env.NODE_ENV !== 'test') {
    try {
      authChannel = new BroadcastChannel('yc_auth_sync');
      authChannel.onmessage = (msg) => {
        const data = msg.data as { type?: string; idToken?: string } | undefined;
        if (!data) return;
        if (data.type === 'SIGNED_OUT') {
          lastSyncedCookieToken = '';
          try {
            sessionStorage.removeItem('yc_id_token');
          } catch {}
          setSharedAuthSnapshot({ loading: false, user: null, idToken: null, error: null });
        } else if (data.type === 'TOKEN_UPDATED' && data.idToken) {
          try {
            sessionStorage.setItem('yc_id_token', data.idToken);
          } catch {}
          setSharedAuthSnapshot({ loading: false, idToken: data.idToken, error: null });
        }
      };
    } catch {}
  }

  void ensureFirebasePersistence(services.auth).then(() => {
    if (typeof services.auth.authStateReady === 'function') {
      return services.auth.authStateReady().catch(() => {});
    }
  });

  onIdTokenChanged(services.auth, async (nextUser) => {
    if (!nextUser) {
      const stored = getStoredFallbackToken();
      const validStored = stored && !isTokenExpiringSoon(stored, 0) ? stored : null;
      setSharedAuthSnapshot({
        configured: true,
        loading: false,
        user: null,
        idToken: validStored,
        error: null,
      });
      return;
    }
    try {
      const token = await nextUser.getIdToken();
      if (typeof window !== 'undefined') {
        try {
          sessionStorage.setItem('yc_id_token', token);
        } catch {}
      }
      setSharedAuthSnapshot({
        configured: true,
        loading: false,
        user: nextUser,
        idToken: token,
        error: null,
      });
      void syncServerAuthSession(token);
      broadcastAuthEvent({ type: 'TOKEN_UPDATED', idToken: token });
    } catch {
      setSharedAuthSnapshot({
        configured: true,
        loading: false,
        error: 'تعذّر التحقق من جلسة Firebase الحالية',
      });
    }
  });

  if (process.env.NODE_ENV !== 'test') {
    const refreshIfNeeded = () => {
      if (services.auth.currentUser && isTokenExpiringSoon(authSnapshot.idToken, 300)) {
        void getFreshFirebaseIdToken(true).catch(() => {});
      } else if (authSnapshot.idToken && lastSyncedCookieToken !== authSnapshot.idToken) {
        void syncServerAuthSession(authSnapshot.idToken);
      }
    };
    window.addEventListener('focus', refreshIfNeeded);
    window.addEventListener('online', refreshIfNeeded);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        refreshIfNeeded();
      }
    });
  }
}

function subscribeAuthStore(listener: () => void): () => void {
  initAuthCoordinator();
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

function getClientAuthSnapshot(): InternalAuthSnapshot {
  if (typeof window === 'undefined') return SERVER_SNAPSHOT;
  initAuthCoordinator();
  return authSnapshot;
}

function getServerAuthSnapshot(): InternalAuthSnapshot {
  return SERVER_SNAPSHOT;
}

export function useFirebaseAuthSession(): FirebaseAuthSessionState {
  const snapshot = useSyncExternalStore(
    subscribeAuthStore,
    getClientAuthSnapshot,
    getServerAuthSnapshot
  );

  const signIn = useCallback(async (email: string, password: string) => {
    setSharedAuthSnapshot({ error: null, loading: true });
    try {
      await signInFirebaseStaff(email, password);
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'فشل تسجيل الدخول بحساب Firebase';
      setSharedAuthSnapshot({ error: msg, loading: false });
      throw err;
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOutFirebaseStaff();
  }, []);

  return {
    configured: snapshot.configured,
    loading: snapshot.loading,
    user: snapshot.user,
    idToken: snapshot.idToken,
    error: snapshot.error,
    signIn,
    signOut: signOutUser,
  };
}

export function subscribeSessionLessonScores(params: {
  tenantId: string;
  sessionId: string;
  onExams: (exams: LessonExamRecord[]) => void;
  onGrades: (grades: LessonGradeRecord[]) => void;
  onError?: (message: string) => void;
}): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const services = getFirebaseClientServices();
  if (!services || !services.auth.currentUser) {
    return () => undefined;
  }

  let unsubExams: (() => void) | undefined;
  let unsubGrades: (() => void) | undefined;
  let active = true;

  void (async () => {
    try {
      const { collection, getFirestore, onSnapshot, query, where } = await import('firebase/firestore');
      if (!active) return;
      const db = cachedDb ?? getFirestore(services.app);
      cachedDb = db;
      const examsQuery = query(
        collection(db, 'lesson_exams'),
        where('tenantId', '==', params.tenantId),
        where('sessionId', '==', params.sessionId)
      );
      const gradesQuery = query(
        collection(db, 'lesson_grades'),
        where('tenantId', '==', params.tenantId),
        where('sessionId', '==', params.sessionId)
      );

      unsubExams = onSnapshot(
        examsQuery,
        (snapshot) => {
          if (!active) return;
          const exams = snapshot.docs.map((doc) => doc.data() as LessonExamRecord);
          params.onExams(exams);
        },
        (err) => {
          if (!active) return;
          params.onError?.(err.message || 'تعذّر مزامنة اختبارات الحصة من Firestore');
        }
      );

      unsubGrades = onSnapshot(
        gradesQuery,
        (snapshot) => {
          if (!active) return;
          const grades = snapshot.docs.map((doc) => doc.data() as LessonGradeRecord);
          params.onGrades(grades);
        },
        (err) => {
          if (!active) return;
          params.onError?.(err.message || 'تعذّر مزامنة الدرجات اللحظية من Firestore');
        }
      );
    } catch (err) {
      if (!active) return;
      params.onError?.(err instanceof Error ? err.message : 'تعذّر الاتصال بـ Firestore');
    }
  })();

  return () => {
    active = false;
    unsubExams?.();
    unsubGrades?.();
  };
}

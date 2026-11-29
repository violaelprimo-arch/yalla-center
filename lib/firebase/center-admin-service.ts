import {
  getFirebaseApiKey,
  getFirebaseProjectId,
  getServiceAccountAccessToken,
  verifyFirebaseIdToken,
  type ILessonScoreStore,
} from './server';
import { getArabicAuthErrorMessage } from './errors';

export interface SetCenterAdminInput {
  tenantId: string;
  tenantSlug: string;
  adminUsername: string;
  adminPassword?: string;
  adminEmail?: string;
  adminName?: string;
  adminPhone?: string;
  previousUsername?: string;
}

export interface SetCenterAdminResult {
  success: boolean;
  uid: string;
  username: string;
  email: string;
  tenantId: string;
  tenantSlug: string;
  message: string;
}

/**
 * Validates admin username syntax: 3-32 characters, lowercase alphanumeric and underscore/hyphen/period.
 */
export function validateAdminUsername(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (!clean) {
    throw new Error('اسم المستخدم مطلوب');
  }
  if (clean.length < 3 || clean.length > 32) {
    throw new Error('اسم المستخدم يجب أن يتراوح طوله بين 3 و 32 حرفاً');
  }
  if (!/^[a-z0-9_.-]+$/.test(clean)) {
    throw new Error('اسم المستخدم يقبل الحروف الإنجليزية والأرقام والرموز (_ . -) فقط بدون مسافات');
  }
  return clean;
}

/**
 * Provisions or updates Firebase Authentication account for a Center Admin.
 */
async function provisionOrUpdateAuthAccount(
  uid: string,
  email: string,
  password?: string,
  callerIdToken?: string
): Promise<string> {
  const projectId = getFirebaseProjectId();
  const serviceToken = await getServiceAccountAccessToken(
    fetch,
    'https://www.googleapis.com/auth/identitytoolkit'
  ).catch(() => null);

  if (serviceToken) {
    const base = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts`;
    const headers = {
      Authorization: `Bearer ${serviceToken}`,
      'Content-Type': 'application/json',
    };

    // Try lookup by localId first
    const lookupRes = await fetch(`${base}:lookup`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ localId: [uid] }),
    });
    const lookupData = (await lookupRes.json().catch(() => null)) as {
      users?: Array<{ localId: string; email?: string }>;
    } | null;

    const userExists = lookupData?.users && lookupData.users.length > 0;

    if (userExists) {
      if (password) {
        const updateRes = await fetch(`${base}:update`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ localId: uid, password, email }),
        });
        if (!updateRes.ok) {
          const errData = await updateRes.json().catch(() => null);
          throw new Error(errData?.error?.message || 'تعذّر تحديث كلمة المرور في حساب السحابة');
        }
      }
      return uid;
    }

    // Create new account if not found
    const createRes = await fetch(base, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        localId: uid,
        email,
        password: password || 'YallaCenter2026!',
      }),
    });
    const createData = (await createRes.json().catch(() => null)) as {
      localId?: string;
      error?: { message?: string };
    } | null;

    if (createRes.ok && createData?.localId) {
      return createData.localId;
    }

    // If email already exists, update its localId or password
    if (createData?.error?.message?.includes('EMAIL_EXISTS')) {
      const emailLookup = await fetch(`${base}:lookup`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: [email] }),
      });
      const emailData = (await emailLookup.json().catch(() => null)) as {
        users?: Array<{ localId: string }>;
      } | null;
      const existingUid = emailData?.users?.[0]?.localId;
      if (existingUid) {
        if (password) {
          await fetch(`${base}:update`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ localId: existingUid, password }),
          });
        }
        return existingUid;
      }
    }

    throw new Error(createData?.error?.message || 'تعذّر إنشاء حساب السنتر في Firebase Auth');
  }

  // Fallback using public Firebase Auth REST API with API Key
  const apiKey = getFirebaseApiKey();

  // Only use accounts:update when callerIdToken belongs to this target center admin email
  if (callerIdToken && password) {
    const verifiedCaller = await verifyFirebaseIdToken(callerIdToken).catch(() => null);
    if (verifiedCaller?.email?.trim().toLowerCase() === email.trim().toLowerCase()) {
      const updateRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: callerIdToken, password, returnSecureToken: true }),
        }
      );
      const updateData = (await updateRes.json().catch(() => null)) as {
        localId?: string;
        error?: { message?: string };
      } | null;
      if (updateRes.ok) {
        return updateData?.localId || verifiedCaller.uid || uid;
      }
      throw new Error(
        getArabicAuthErrorMessage(updateData?.error?.message, 'تعذّر تحديث كلمة المرور في حساب السحابة')
      );
    }
  }

  // Create or verify account via accounts:signUp when password is provided
  if (password) {
    const signUpRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      }
    );
    const signUpData = (await signUpRes.json().catch(() => null)) as {
      localId?: string;
      error?: { message?: string };
    } | null;

    if (signUpRes.ok && signUpData?.localId) {
      return signUpData.localId;
    }

    if (signUpData?.error?.message === 'EMAIL_EXISTS') {
      // Account exists with this email; verify whether it already uses this password
      const signInRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true }),
        }
      );
      const signInData = (await signInRes.json().catch(() => null)) as {
        localId?: string;
        error?: { message?: string };
      } | null;
      if (signInRes.ok && signInData?.localId) {
        return signInData.localId;
      }

      throw new Error(
        'هذا البريد مسجل مسبقاً بكلمة مرور مختلفة، ولا يمكن إعادة ضبط كلمة المرور عن بُعد بدون تفعيل بيانات حساب الخدمة (FIREBASE_ADMIN) على الخادم.'
      );
    }

    throw new Error(
      getArabicAuthErrorMessage(signUpData?.error?.message, 'تعذّر إنشاء حساب مدير السنتر في السحابة')
    );
  }

  return uid;
}

/**
 * Centrally creates or updates Center Administrator username, password, and permissions.
 */
export async function createOrUpdateCenterAdminCredentials(
  store: ILessonScoreStore,
  input: SetCenterAdminInput,
  callerIdToken?: string
): Promise<SetCenterAdminResult> {
  const username = validateAdminUsername(input.adminUsername);

  if (input.adminPassword && input.adminPassword.length < 8) {
    throw new Error('كلمة المرور يجب ألا تقل عن 8 أحرف');
  }

  // Clean and prepare email
  const cleanTenantSlug = input.tenantSlug.toLowerCase().trim();
  const cleanEmail =
    input.adminEmail?.trim().toLowerCase() ||
    `admin_${username}@${cleanTenantSlug}.yallacenter.local`;

  // Verify username uniqueness in system_usernames
  const usernameDocPath = `system_usernames/${username}`;
  const existingUsernameDoc = await store.getDocument<{
    tenantId?: string;
    uid?: string;
    username?: string;
  }>(usernameDocPath);

  if (existingUsernameDoc.exists) {
    const data = existingUsernameDoc.data;
    if (data.tenantId && data.tenantId !== input.tenantId) {
      throw new Error(`اسم المستخدم «${username}» مستخدم بالفعل في مركز تعليمي آخر`);
    }
  }

  // Preserve existing Auth UID when renaming username without changing password
  let fallbackUid = `admin_${input.tenantId}`;
  if (existingUsernameDoc.exists && existingUsernameDoc.data.uid) {
    fallbackUid = existingUsernameDoc.data.uid;
  } else if (input.previousUsername) {
    const prevDoc = await store.getDocument<{ uid?: string; tenantId?: string }>(
      `system_usernames/${input.previousUsername.trim().toLowerCase()}`
    );
    if (prevDoc.exists && prevDoc.data.tenantId === input.tenantId && prevDoc.data.uid) {
      fallbackUid = prevDoc.data.uid;
    }
  }

  const authUid = await provisionOrUpdateAuthAccount(
    fallbackUid,
    cleanEmail,
    input.adminPassword,
    callerIdToken
  );
  const uid = authUid || fallbackUid;

  const nowIso = new Date().toISOString();
  const writes: any[] = [];

  // 1. Write system_usernames document for fast, tenant-aware username lookup
  writes.push({
    type: 'set',
    documentPath: usernameDocPath,
    data: {
      username,
      email: cleanEmail,
      uid,
      tenantId: input.tenantId,
      tenantSlug: cleanTenantSlug,
      role: 'CENTER_ADMIN',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  // 2. If username changed, delete old username doc
  if (input.previousUsername) {
    const cleanPrevious = input.previousUsername.trim().toLowerCase();
    if (cleanPrevious && cleanPrevious !== username) {
      writes.push({
        type: 'delete',
        documentPath: `system_usernames/${cleanPrevious}`,
      });
    }
  }

  // 3. Register or update staff_memberships document (required by firestore.rules and login route)
  writes.push({
    type: 'set',
    documentPath: `staff_memberships/${uid}`,
    data: {
      uid,
      email: cleanEmail,
      displayName: input.adminName || 'مدير السنتر',
      tenantId: input.tenantId,
      role: 'CENTER_ADMIN',
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  // 4. Register or update users document
  writes.push({
    type: 'set',
    documentPath: `users/${uid}`,
    data: {
      id: uid,
      uid,
      fullName: input.adminName || 'مدير السنتر',
      username,
      email: cleanEmail,
      phone: input.adminPhone || '',
      tenantId: input.tenantId,
      role: 'CENTER_ADMIN',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  });

  // 5. Update tenants document with the new admin credentials metadata
  const tenantDoc = await store.getDocument<Record<string, unknown>>(`tenants/${input.tenantId}`);
  if (tenantDoc.exists) {
    writes.push({
      type: 'set',
      documentPath: `tenants/${input.tenantId}`,
      data: {
        ...tenantDoc.data,
        adminUsername: username,
        adminEmail: cleanEmail,
        ...(input.adminName ? { adminName: input.adminName } : {}),
        ...(input.adminPhone ? { adminPhone: input.adminPhone } : {}),
        updatedAt: nowIso,
      },
    });
  }

  await store.commit(writes);

  return {
    success: true,
    uid,
    username,
    email: cleanEmail,
    tenantId: input.tenantId,
    tenantSlug: cleanTenantSlug,
    message: 'تم تعيين وتحديث اسم المستخدم وكلمة المرور لمدير السنتر بنجاح',
  };
}

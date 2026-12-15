import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDataProvider } from '@/lib/dal/factory';
import {
  authorizeStaffMember,
  CenterOperationsError,
} from '@/lib/firebase/center-operations-service';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  verifyFirebaseIdToken,
} from '@/lib/firebase/server';
import {
  defaultOverdueReminderSettings,
  type OverdueReminderSettings,
} from '@/lib/notifications/overdue-reminders';

export const dynamic = 'force-dynamic';

const settingsSchema = z.object({
  enabled: z.boolean(),
  scheduleHourCairo: z.number().int().min(0).max(23),
  scheduleDaysOfWeek: z.array(z.number().int().min(0).max(6)).max(7),
  minBalanceDue: z.number().min(1).max(100000),
  messageTemplateAr: z.string().trim().min(10, 'نص التذكير قصير جدًا').max(600),
});

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ centerSlug: string }> | { centerSlug: string } }
) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const bearer = extractBearerToken(req.headers.get('authorization'));
    if (!bearer) throw new CenterOperationsError(401, 'يرجى تسجيل الدخول للمتابعة.');

    const dal = getDataProvider(bearer);
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) throw new CenterOperationsError(404, 'السنتر غير موجود أو غير نشط.');

    const { uid } = await verifyFirebaseIdToken(bearer);
    const store = await createServerFirestoreStore({ callerIdToken: bearer });
    await authorizeStaffMember(store, uid, tenant.id, ['CENTER_ADMIN', 'ACCOUNTANT', 'PLATFORM_OWNER']);

    const snap = await store
      .getDocument<OverdueReminderSettings>(`center_reminder_settings/${tenant.id}`)
      .catch(() => null);

    return reply({
      settings:
        snap?.exists && snap.data
          ? { ...defaultOverdueReminderSettings(tenant.id), ...snap.data }
          : defaultOverdueReminderSettings(tenant.id),
    });
  } catch (err) {
    if (err instanceof CenterOperationsError || err instanceof FirebaseAuthError) {
      return reply({ message: err.message }, err.status);
    }
    return reply({ message: 'تعذّر تحميل إعدادات التذكير التلقائي.' }, 500);
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ centerSlug: string }> | { centerSlug: string } }
) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const bearer = extractBearerToken(req.headers.get('authorization'));
    if (!bearer) throw new CenterOperationsError(401, 'يرجى تسجيل الدخول للمتابعة.');

    const dal = getDataProvider(bearer);
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) throw new CenterOperationsError(404, 'السنتر غير موجود أو غير نشط.');

    const { uid } = await verifyFirebaseIdToken(bearer);
    const store = await createServerFirestoreStore({ callerIdToken: bearer });
    await authorizeStaffMember(store, uid, tenant.id, ['CENTER_ADMIN', 'PLATFORM_OWNER']);

    const body = await req.json().catch(() => null);
    const parsed = settingsSchema.safeParse(body);
    if (!parsed.success) {
      return reply({ message: parsed.error.issues[0]?.message || 'بيانات غير صالحة.' }, 400);
    }

    const nextSettings: OverdueReminderSettings = {
      tenantId: tenant.id,
      ...parsed.data,
      updatedAt: new Date().toISOString(),
    };

    await store.commit([
      {
        type: 'set',
        documentPath: `center_reminder_settings/${tenant.id}`,
        data: nextSettings as unknown as Record<string, unknown>,
      },
    ]);

    return reply({ ok: true, settings: nextSettings, message: 'تم حفظ إعدادات التذكير التلقائي بالمتأخرات.' });
  } catch (err) {
    if (err instanceof CenterOperationsError || err instanceof FirebaseAuthError) {
      return reply({ message: err.message }, err.status);
    }
    return reply({ message: 'تعذّر حفظ إعدادات التذكير التلقائي.' }, 500);
  }
}

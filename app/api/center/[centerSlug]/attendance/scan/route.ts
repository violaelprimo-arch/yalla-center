import { createHash } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getReceptionDataProvider, isCloudProductionMode } from '@/lib/dal/factory';
import { receptionSessionState } from '@/lib/attendance/reception';
import { recordReceptionScan } from '@/lib/attendance/checkin';
import { sendMetaWhatsAppTemplate } from '@/lib/notifications/meta-whatsapp';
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

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ centerSlug: string }> | { centerSlug: string } }
) {
  try {
    const resolvedParams = await Promise.resolve(params);
    const { centerSlug } = resolvedParams;

    const bearer = extractBearerToken(req.headers.get('authorization'));
    const dal = getReceptionDataProvider(undefined, bearer ?? undefined);
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant) {
      return NextResponse.json(
        { success: false, error: 'CENTER_NOT_FOUND', message: 'السنتر غير موجود' },
        { status: 404 }
      );
    }

    let verifiedCashierUid: string | undefined;
    let idempotencyStore: Awaited<ReturnType<typeof createServerFirestoreStore>> | null = null;
    if (isCloudProductionMode() || bearer) {
      if (!bearer) {
        return NextResponse.json(
          { success: false, error: 'UNAUTHORIZED', message: 'سجّل الدخول بحساب الاستقبال أو الإدارة' },
          { status: 401 }
        );
      }
      const { uid } = await verifyFirebaseIdToken(bearer);
      const store = await createServerFirestoreStore({ callerIdToken: bearer });
      await authorizeStaffMember(store, uid, tenant.id, [
        'CENTER_ADMIN',
        'BRANCH_MANAGER',
        'RECEPTIONIST',
        'TEACHER',
        'PLATFORM_OWNER',
      ]);
      verifiedCashierUid = uid;
      idempotencyStore = store;
    }

    const body = await req.json();
    const { sessionId, studentCodeOrBarcode, verificationMethod, cashierUserId, idempotencyKey } = body;

    if (!sessionId || !studentCodeOrBarcode) {
      return NextResponse.json(
        {
          success: false,
          error: 'MISSING_FIELDS',
          message: 'معرف الحصة وكود الطالب أو الباركود مطلوبان',
        },
        { status: 400 }
      );
    }

    // Server-side idempotency key deduplication for offline-queued retries
    const cleanIdempotencyKey = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
    const idempotencyDocPath =
      cleanIdempotencyKey && idempotencyStore
        ? `attendance_idempotency/${tenant.id}_${createHash('sha256').update(cleanIdempotencyKey).digest('hex')}`
        : null;

    if (idempotencyDocPath && idempotencyStore) {
      const existingOp = await idempotencyStore
        .getDocument<{ result: Record<string, unknown> }>(idempotencyDocPath)
        .catch(() => null);
      if (existingOp?.exists && existingOp.data?.result) {
        return NextResponse.json(
          { ...existingOp.data.result, idempotentReplay: true },
          { status: 200 }
        );
      }
    }

    const session = await dal.getSessionById(tenant.id, sessionId);
    if (session && !receptionSessionState(session)) {
      return NextResponse.json(
        { success: false, error: 'SESSION_CLOSED', message: 'الحصة غير متاحة لتسجيل الحضور' },
        { status: 409 }
      );
    }

    const result = isCloudProductionMode()
      ? await (async () => {
          const scan = await dal.recordAttendanceScan(
            tenant.id,
            sessionId,
            studentCodeOrBarcode,
            verifiedCashierUid || cashierUserId,
            verificationMethod || 'barcode'
          );
          return {
            success: scan.success,
            isNewRecord: scan.isNewRecord,
            isDuplicate: scan.isDuplicate,
            attendance: scan.attendance,
            student: scan.student,
            session: scan.session,
            balanceAlert: scan.balanceAlert,
            messageArabic: scan.messageAr,
          };
        })()
      : await recordReceptionScan({
          tenantId: tenant.id,
          sessionId,
          studentCodeOrBarcode,
          verificationMethod: verificationMethod || 'barcode',
          cashierUserId: verifiedCashierUid || cashierUserId,
        });

    // Send Meta WhatsApp Cloud API attendance notification for newly recorded attendance
    const scanTyped = result as {
      isNewRecord?: boolean;
      student?: { id: string; fullName: string; guardianPhone?: string; phone?: string };
      session?: { id: string; sessionDate?: string; startTime?: string };
    };
    if (scanTyped.isNewRecord && scanTyped.student) {
      const guardianPhone = scanTyped.student.guardianPhone || scanTyped.student.phone;
      if (guardianPhone) {
        await sendMetaWhatsAppTemplate(
          {
            tenantId: tenant.id,
            recipientPhone: guardianPhone,
            recipientUserId: scanTyped.student.id,
            templateName: 'attendance_present_ar',
            bodyParameters: [
              scanTyped.student.fullName,
              scanTyped.session?.sessionDate || new Date().toISOString().slice(0, 10),
              scanTyped.session?.startTime || '',
              tenant.nameAr,
            ],
            metadata: { sessionId, studentId: scanTyped.student.id },
          },
          { store: idempotencyStore }
        ).catch(() => {});
      }
    }

    if (idempotencyDocPath && idempotencyStore) {
      await idempotencyStore
        .commit([
          {
            type: 'set',
            documentPath: idempotencyDocPath,
            data: {
              tenantId: tenant.id,
              idempotencyKey: cleanIdempotencyKey,
              result,
              createdAt: new Date().toISOString(),
            },
          },
        ])
        .catch(() => {});
    }

    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    if (err instanceof CenterOperationsError || err instanceof FirebaseAuthError) {
      return NextResponse.json(
        { success: false, error: 'AUTH_ERROR', message: err.message },
        { status: err.status }
      );
    }
    const message = err instanceof Error ? err.message : 'حدث خطأ أثناء تسجيل الحضور';
    const isNotFound = message.includes('لم يتم العثور على طالب') || message.includes('غير موجودة');
    return NextResponse.json(
      {
        success: false,
        error: isNotFound ? 'STUDENT_OR_SESSION_NOT_FOUND' : 'INTERNAL_ERROR',
        message,
      },
      { status: isNotFound ? 404 : 500 }
    );
  }
}

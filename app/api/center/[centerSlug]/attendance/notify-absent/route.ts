import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getReceptionDataProvider } from '@/lib/dal/factory';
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
import { sendMetaWhatsAppTemplate } from '@/lib/notifications/meta-whatsapp';

export const dynamic = 'force-dynamic';

const schema = z.object({
  sessionId: z.string().trim().min(1),
  absentStudentIds: z.array(z.string().trim().min(1)).min(1).max(200),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ centerSlug: string }> | { centerSlug: string } }
) {
  try {
    const { centerSlug } = await Promise.resolve(params);
    const bearer = extractBearerToken(req.headers.get('authorization'));
    if (!bearer) {
      throw new CenterOperationsError(401, 'يرجى تسجيل الدخول للمتابعة.');
    }

    const dal = getReceptionDataProvider(undefined, bearer);
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) {
      throw new CenterOperationsError(404, 'السنتر غير موجود أو غير نشط.');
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

    const body = await req.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: 'بيانات الإشعار غير صالحة.' }, { status: 400 });
    }

    const session = await dal.getSessionById(tenant.id, parsed.data.sessionId);
    if (!session) {
      return NextResponse.json({ success: false, message: 'الحصة غير موجودة.' }, { status: 404 });
    }

    const students = await dal.getUsers(tenant.id, { role: 'STUDENT' });
    const targetStudents = students.filter((s) => parsed.data.absentStudentIds.includes(s.id));

    const results = [];
    for (const student of targetStudents) {
      const guardianPhone = student.guardianPhone || student.phone;
      if (!guardianPhone) continue;
      const res = await sendMetaWhatsAppTemplate(
        {
          tenantId: tenant.id,
          recipientPhone: guardianPhone,
          recipientUserId: student.id,
          templateName: 'attendance_absent_ar',
          bodyParameters: [
            student.fullName,
            session.sessionDate,
            session.startTime,
            tenant.nameAr,
          ],
          metadata: { sessionId: session.id, studentId: student.id },
        },
        { store }
      );
      results.push({ studentId: student.id, ...res });
    }

    return NextResponse.json({
      success: true,
      processedCount: results.length,
      sentCount: results.filter((r) => r.status === 'sent').length,
      queuedCount: results.filter((r) => r.status === 'queued').length,
      results,
    });
  } catch (err) {
    if (err instanceof CenterOperationsError || err instanceof FirebaseAuthError) {
      return NextResponse.json({ success: false, message: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, message: 'تعذّر إرسال إشعارات الغياب.' }, { status: 500 });
  }
}

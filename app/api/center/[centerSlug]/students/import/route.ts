import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDataProvider } from '@/lib/dal/factory';
import {
  authorizeStaffMember,
  CenterOperationsError,
  COLLECTIONS,
} from '@/lib/firebase/center-operations-service';
import type { FirestoreWriteOperation } from '@/lib/firebase/firestore-rest';
import {
  createServerFirestoreStore,
  extractBearerToken,
  FirebaseAuthError,
  verifyFirebaseIdToken,
} from '@/lib/firebase/server';
import { normalizeImportPhone } from '@/lib/students/excel-import';

export const dynamic = 'force-dynamic';

const EGYPTIAN_MOBILE_RE = /^01[0125]\d{8}$/;

const importRowSchema = z.object({
  fullName: z.string().trim().min(2, 'اسم الطالب مطلوب'),
  phone: z.string().trim().optional().default(''),
  guardianPhone: z.string().trim().optional().default(''),
  resolvedStageId: z.string().trim().optional().default(''),
  resolvedGradeId: z.string().trim().optional().default(''),
  studentCode: z.string().trim().optional().default(''),
  schoolName: z.string().trim().optional().default(''),
  email: z.string().trim().optional().default(''),
});

const payloadSchema = z.object({
  rows: z.array(importRowSchema).min(1, 'لا توجد صفوف صالحة للاستيراد').max(500, 'الحد الأقصى 500 طالب في الدفعة الواحدة'),
});

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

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

    const dal = getDataProvider(bearer);
    const tenant = await dal.getTenantBySlug(centerSlug);
    if (!tenant?.isActive) {
      throw new CenterOperationsError(404, 'السنتر غير موجود أو غير نشط.');
    }

    const { uid } = await verifyFirebaseIdToken(bearer);
    const store = await createServerFirestoreStore({ callerIdToken: bearer });
    const membership = await authorizeStaffMember(store, uid, tenant.id, [
      'CENTER_ADMIN',
      'BRANCH_MANAGER',
      'RECEPTIONIST',
      'PLATFORM_OWNER',
    ]);

    const body = await req.json().catch(() => null);
    const parsed = payloadSchema.safeParse(body);
    if (!parsed.success) {
      return reply(
        { success: false, message: parsed.error.issues[0]?.message || 'بيانات الاستيراد غير صالحة.' },
        400
      );
    }

    const now = new Date().toISOString();
    const writes: FirestoreWriteOperation[] = [];
    const createdStudents: Array<{ id: string; fullName: string; studentCode: string }> = [];

    for (const row of parsed.data.rows) {
      const phone = normalizeImportPhone(row.phone);
      const guardianPhone = normalizeImportPhone(row.guardianPhone);
      if (!phone && !guardianPhone) continue;
      if (phone && !EGYPTIAN_MOBILE_RE.test(phone)) continue;
      if (guardianPhone && !EGYPTIAN_MOBILE_RE.test(guardianPhone)) continue;

      const id = `std-${randomUUID().slice(0, 8)}`;
      const studentCode =
        row.studentCode.trim() || `YC-${Math.floor(100000 + Math.random() * 900000)}`;

      const studentDoc = {
        id,
        tenantId: tenant.id,
        role: 'STUDENT',
        fullName: row.fullName.trim(),
        phone: phone || guardianPhone,
        guardianPhone: guardianPhone || phone,
        email: row.email.trim() || `${studentCode.toLowerCase()}@student.yallacenter.app`,
        stage: row.resolvedStageId,
        grade: row.resolvedGradeId,
        studentCode,
        schoolName: row.schoolName.trim(),
        balanceDue: 0,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      writes.push({
        type: 'set',
        documentPath: `${COLLECTIONS.students}/${tenant.id}~${id}`,
        data: studentDoc,
      });
      createdStudents.push({ id, fullName: studentDoc.fullName, studentCode });
    }

    if (writes.length === 0) {
      return reply({ success: false, message: 'لم يتم قبول أي صف صالح للاستيراد.' }, 400);
    }

    // Firestore batch commit (chunked by 400 writes max)
    for (let i = 0; i < writes.length; i += 400) {
      await store.commit(writes.slice(i, i + 400));
    }

    // Audit log
    const auditId = `audit-${randomUUID().slice(0, 10)}`;
    await store
      .commit([
        {
          type: 'set',
          documentPath: `audit_logs/${tenant.id}~${auditId}`,
          data: {
            id: auditId,
            tenantId: tenant.id,
            actorUid: uid,
            actorRole: membership.role,
            action: 'STUDENT_IMPORT',
            targetType: 'student',
            targetId: `batch_${createdStudents.length}`,
            after: { importedCount: createdStudents.length },
            timestamp: now,
            userAgent: req.headers.get('user-agent') || '',
          },
        },
      ])
      .catch(() => {});

    return reply({
      success: true,
      importedCount: createdStudents.length,
      students: createdStudents,
      message: `تم استيراد ${createdStudents.length} طالب بنجاح إلى سجل السنتر.`,
    });
  } catch (err) {
    if (err instanceof CenterOperationsError || err instanceof FirebaseAuthError) {
      return reply({ success: false, message: err.message }, err.status);
    }
    return reply(
      { success: false, message: err instanceof Error ? err.message : 'تعذّر إتمام الاستيراد.' },
      500
    );
  }
}

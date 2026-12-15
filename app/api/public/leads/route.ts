import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerFirestoreStore } from '@/lib/firebase/server';
import {
  checkPublicRateLimit,
  extractClientIp,
  isValidEgyptianMobile,
  normalizeEgyptianPhone,
  verifyTurnstileToken,
} from '@/lib/saas/public-server';

export const dynamic = 'force-dynamic';

const leadSchema = z.object({
  kind: z.enum(['subscription', 'demo', 'complaint']),
  centerName: z.string().trim().max(150).optional(),
  contactPerson: z.string().trim().max(150).optional(),
  senderName: z.string().trim().max(150).optional(),
  phone: z.string().trim().min(1, 'يرجى إدخال رقم الهاتف المصري.'),
  email: z.string().trim().email('يرجى إدخال بريد إلكتروني صحيح.'),
  governorate: z.string().trim().max(80).optional(),
  branchCount: z.coerce.number().int().min(1).max(200).optional(),
  approxStudentsCount: z.coerce.number().int().min(1).max(100000).optional(),
  requestedPlanId: z.string().trim().max(100).optional(),
  requestedPlanName: z.string().trim().max(120).optional(),
  preferredContactMethod: z.enum(['phone', 'whatsapp', 'email']).optional(),
  preferredDate: z.string().trim().max(40).optional(),
  subject: z.string().trim().max(200).optional(),
  description: z.string().trim().max(3000).optional(),
  notes: z.string().trim().max(2000).optional(),
  website_url: z.string().optional(), // Honeypot field
  turnstileToken: z.string().optional(),
});

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const raw = await req.json().catch(() => null);
  const parsed = leadSchema.safeParse(raw);
  if (!parsed.success) {
    return reply({ message: parsed.error.issues[0]?.message || 'يرجى مراجعة البيانات المدخلة.' }, 400);
  }

  const input = parsed.data;

  // 1. Honeypot check against automated bots
  if (input.website_url && input.website_url.trim().length > 0) {
    return reply({ message: 'تم رفض الطلب بسبب الاشتباه في نشاط آلي.' }, 400);
  }

  // 2. Egyptian mobile validation (010, 011, 012, 015 + 8 digits)
  const normalizedPhone = normalizeEgyptianPhone(input.phone);
  if (!isValidEgyptianMobile(normalizedPhone)) {
    return reply(
      {
        message: 'يرجى إدخال رقم هاتف مصري صحيح مكون من 11 رقمًا (يبدأ بـ 010 أو 011 أو 012 أو 015).',
      },
      400
    );
  }

  const clientIp = extractClientIp(req);

  // 3. Cloudflare Turnstile verification (when configured)
  const turnstileCheck = await verifyTurnstileToken(input.turnstileToken, clientIp);
  if (!turnstileCheck.ok) {
    return reply({ message: turnstileCheck.error || 'فشل التحقق الأمني.' }, 400);
  }

  const store = await createServerFirestoreStore({ callerIdToken: '', requireServiceAccount: true });

  // 4. Server-side Rate Limiting (max 5 requests per 15 minutes per IP)
  const rate = await checkPublicRateLimit(store, `leads:${clientIp}`, 5, 900);
  if (!rate.allowed) {
    return reply(
      {
        message: 'تم إرسال عدة طلبات خلال وقت قصير. يرجى الانتظار بضع دقائق ثم المحاولة مرة أخرى.',
      },
      429
    );
  }

  const now = new Date().toISOString();

  if (input.kind === 'complaint') {
    if (!input.senderName?.trim() || !input.subject?.trim() || !input.description?.trim()) {
      return reply({ message: 'يرجى استكمال الاسم وموضوع الرسالة والتفاصيل.' }, 400);
    }
    const id = `cmp-${randomUUID().slice(0, 8)}`;
    const complaint = {
      id,
      senderName: input.senderName.trim(),
      email: input.email.trim(),
      phone: normalizedPhone,
      centerName: input.centerName?.trim() || '',
      subject: input.subject.trim(),
      description: input.description.trim(),
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };
    await store.commit([{ type: 'set', documentPath: `platform_complaints/${id}`, data: complaint }]);
    return reply({
      ok: true,
      id,
      message: `تم تسجيل رسالتك في صندوق المنصة برقم (#${id}). نشكر اهتمامك وحرصك على التطوير.`,
    });
  }

  if (!input.centerName?.trim() || !input.contactPerson?.trim()) {
    return reply({ message: 'يرجى إدخال اسم السنتر واسم المسؤول.' }, 400);
  }

  const id = `req-${randomUUID().slice(0, 8)}`;
  const customerRequest = {
    id,
    type: input.kind,
    centerName: input.centerName.trim(),
    contactPerson: input.contactPerson.trim(),
    phone: normalizedPhone,
    email: input.email.trim(),
    governorate: input.governorate?.trim() || 'القاهرة',
    branchCount: input.branchCount ?? 1,
    approxStudentsCount: input.approxStudentsCount ?? 100,
    requestedPlanId: input.requestedPlanId || '',
    requestedPlanName: input.requestedPlanName || '',
    preferredContactMethod: input.preferredContactMethod || 'phone',
    preferredDate: input.preferredDate || '',
    notes:
      input.kind === 'demo' && input.preferredDate
        ? `تاريخ العرض المفضل: ${input.preferredDate}. ملاحظات: ${input.notes || ''}`
        : input.notes || '',
    status: 'new',
    createdAt: now,
    updatedAt: now,
  };

  await store.commit([{ type: 'set', documentPath: `customer_requests/${id}`, data: customerRequest }]);

  return reply({
    ok: true,
    id,
    message:
      input.kind === 'demo'
        ? `تم حجز موعد العرض التوضيحي برقم (#${id}). سيتم تأكيد الموعد هاتفيًا.`
        : `تم استلام طلب الاشتراك بنجاح برقم مرجعي (#${id}). سيتواصل معك فريق الدعم قريبًا.`,
  });
}

import { randomUUID } from 'crypto';
import type { ILessonScoreStore } from '@/lib/firebase/server';

export interface MetaWhatsAppTemplatePayload {
  tenantId: string;
  recipientPhone: string;
  templateName: 'attendance_present_ar' | 'attendance_absent_ar' | 'overdue_payment_reminder_ar';
  languageCode?: string;
  bodyParameters: string[];
  recipientUserId?: string;
  metadata?: Record<string, unknown>;
}

export interface MetaWhatsAppSendResult {
  ok: boolean;
  status: 'sent' | 'queued' | 'failed';
  providerMessageId?: string;
  errorMessage?: string;
  logId: string;
}

export function formatWhatsAppRecipient(rawPhone: string): string | null {
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const digits = String(rawPhone || '')
    .trim()
    .replace(/[٠-٩]/g, (ch) => String(arabicDigits.indexOf(ch)))
    .replace(/\D/g, '');
  if (/^01[0125]\d{8}$/.test(digits)) return `2${digits}`;
  if (/^201[0125]\d{8}$/.test(digits)) return digits;
  if (/^00201[0125]\d{8}$/.test(digits)) return digits.slice(2);
  return null;
}

export function buildMetaTemplateRequest(params: {
  to: string;
  templateName: string;
  languageCode?: string;
  bodyParameters: string[];
}) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: params.to,
    type: 'template',
    template: {
      name: params.templateName,
      language: { code: params.languageCode || 'ar' },
      components: [
        {
          type: 'body',
          parameters: params.bodyParameters.map((text) => ({
            type: 'text',
            text: String(text || '—'),
          })),
        },
      ],
    },
  };
}

export async function sendMetaWhatsAppTemplate(
  payload: MetaWhatsAppTemplatePayload,
  options?: {
    store?: ILessonScoreStore | null;
    accessToken?: string;
    phoneNumberId?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<MetaWhatsAppSendResult> {
  const logId = `notif-${randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const formattedTo = formatWhatsAppRecipient(payload.recipientPhone);

  if (!formattedTo) {
    return {
      ok: false,
      status: 'failed',
      errorMessage: 'رقم واتساب غير صالح للارسال.',
      logId,
    };
  }

  const accessToken =
    options?.accessToken?.trim() || process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim() || '';
  const phoneNumberId =
    options?.phoneNumberId?.trim() || process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim() || '';

  let status: 'sent' | 'queued' | 'failed' = 'queued';
  let providerMessageId: string | undefined;
  let errorMessage: string | undefined;

  if (!accessToken || !phoneNumberId) {
    status = 'queued';
    errorMessage = 'بيانات Meta WhatsApp Cloud API غير مهيأة في الخادم؛ تم حفظ الإشعار في طابور الانتظار.';
  } else {
    const doFetch = options?.fetchImpl ?? fetch;
    const graphUrl = `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`;
    const body = buildMetaTemplateRequest({
      to: formattedTo,
      templateName: payload.templateName,
      languageCode: payload.languageCode || 'ar',
      bodyParameters: payload.bodyParameters,
    });

    try {
      const res = await doFetch(graphUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => null)) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      } | null;

      if (res.ok && data?.messages?.[0]?.id) {
        status = 'sent';
        providerMessageId = data.messages[0].id;
      } else {
        status = 'failed';
        errorMessage = data?.error?.message || `Meta API HTTP ${res.status}`;
      }
    } catch (err) {
      status = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Network error calling Meta Cloud API';
    }
  }

  if (options?.store) {
    await options.store
      .commit([
        {
          type: 'set',
          documentPath: `notification_logs/${payload.tenantId}~${logId}`,
          data: {
            id: logId,
            tenantId: payload.tenantId,
            recipientPhone: formattedTo,
            recipientUserId: payload.recipientUserId || '',
            channel: 'whatsapp',
            templateName: payload.templateName,
            payload: {
              bodyParameters: payload.bodyParameters,
              ...(payload.metadata || {}),
            },
            status,
            providerMessageId: providerMessageId || null,
            errorMessage: errorMessage || null,
            retryCount: 0,
            scheduledAt: now,
            sentAt: status === 'sent' ? now : null,
          },
        },
      ])
      .catch(() => {});
  }

  return {
    ok: status === 'sent',
    status,
    providerMessageId,
    errorMessage,
    logId,
  };
}

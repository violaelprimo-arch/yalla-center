import QRCode from 'qrcode';
import { describe, expect, it, vi } from 'vitest';
import {
  buildMetaTemplateRequest,
  formatWhatsAppRecipient,
  sendMetaWhatsAppTemplate,
} from '@/lib/notifications/meta-whatsapp';

describe('Feature 2: Student QR Card & Meta WhatsApp Cloud API', () => {
  it('generates valid QR code Data URL for student ID card', async () => {
    const dataUrl = await QRCode.toDataURL('STD-2026-01', { width: 120, margin: 1 });
    expect(dataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('formats Egyptian guardian numbers and builds Meta WhatsApp Cloud API template payload', async () => {
    expect(formatWhatsAppRecipient('01012345678')).toBe('201012345678');
    expect(formatWhatsAppRecipient('٠١١٩٨٧٦٥٤٣٢')).toBe('201198765432');
    expect(formatWhatsAppRecipient('12345')).toBeNull();

    const payload = buildMetaTemplateRequest({
      to: '201012345678',
      templateName: 'attendance_present_ar',
      bodyParameters: ['سارة أحمد', '2026-12-16', '16:00', 'سنتر الماهر'],
    });
    expect(payload.messaging_product).toBe('whatsapp');
    expect(payload.type).toBe('template');
    expect(payload.template.name).toBe('attendance_present_ar');
    expect(payload.template.components[0].parameters).toHaveLength(4);

    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ messages: [{ id: 'wamid.test123' }] }), { status: 200 })
    ) as unknown as typeof fetch;

    const sent = await sendMetaWhatsAppTemplate(
      {
        tenantId: 'tenant-1',
        recipientPhone: '01012345678',
        templateName: 'attendance_absent_ar',
        bodyParameters: ['سارة أحمد', '2026-12-16', '16:00', 'سنتر الماهر'],
      },
      {
        accessToken: 'meta-token',
        phoneNumberId: '123456789',
        fetchImpl: mockFetch,
      }
    );

    expect(sent.ok).toBe(true);
    expect(sent.status).toBe('sent');
    expect(sent.providerMessageId).toBe('wamid.test123');
  });
});

import { NextResponse } from 'next/server';
import { getPublicWebsiteAndSettings } from '@/lib/saas/public-server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { config, settings } = await getPublicWebsiteAndSettings();
    return NextResponse.json(
      {
        config,
        settings,
        turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || '',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { message: 'تعذّر تحميل بيانات الصفحة الرئيسية.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

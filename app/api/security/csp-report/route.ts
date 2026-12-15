import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const raw = await request.text();
    if (raw) {
      const parsed = JSON.parse(raw);
      const report = parsed['csp-report'] || parsed.body || parsed;
      console.warn('[CSP Violation Report]', JSON.stringify(report));
    }
  } catch {
    // Ignore malformed report bodies
  }

  return new NextResponse(null, {
    status: 204,
    headers: { 'Cache-Control': 'no-store' },
  });
}

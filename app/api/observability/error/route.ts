import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { reportErrorToSentry } from '@/lib/observability/error-reporter';

export const dynamic = 'force-dynamic';

const schema = z.object({
  name: z.string().max(120).optional(),
  message: z.string().min(1).max(1000),
  stack: z.string().max(4000).optional(),
  route: z.string().max(300).optional(),
});

export async function POST(req: NextRequest) {
  const raw = await req.json().catch(() => null);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const syntheticErr = new Error(parsed.data.message);
  syntheticErr.name = parsed.data.name || 'ClientError';
  if (parsed.data.stack) syntheticErr.stack = parsed.data.stack;

  const { sent } = await reportErrorToSentry(syntheticErr, {
    source: 'client',
    route: parsed.data.route,
  });

  return NextResponse.json({ ok: true, forwardedToSentry: sent }, { headers: { 'Cache-Control': 'no-store' } });
}

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerFirestoreStore } from '@/lib/firebase/server';
import {
  extractClientIp,
  sha256Hex,
  WEBSITE_DRAFT_PATH,
  WEBSITE_PUBLISHED_PATH,
} from '@/lib/saas/public-server';
import { INITIAL_WEBSITE_CONFIG } from '@/lib/saas/service';
import type { WebsiteConfig } from '@/lib/saas/types';

export const dynamic = 'force-dynamic';

const voteSchema = z.object({
  optionId: z.string().trim().min(1, 'يرجى اختيار أحد خيارات الاستطلاع.'),
  pollId: z.string().trim().optional(),
});

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const raw = await req.json().catch(() => null);
  const parsed = voteSchema.safeParse(raw);
  if (!parsed.success) {
    return reply({ message: parsed.error.issues[0]?.message || 'بيانات التصويت غير صالحة.' }, 400);
  }

  const store = await createServerFirestoreStore({ callerIdToken: '', requireServiceAccount: true });
  const pubSnap = await store.getDocument<WebsiteConfig>(WEBSITE_PUBLISHED_PATH).catch(() => null);
  const currentConfig: WebsiteConfig =
    pubSnap?.exists && pubSnap.data ? pubSnap.data : INITIAL_WEBSITE_CONFIG;

  const activePoll = currentConfig.activePoll;
  if (!activePoll || !activePoll.isActive) {
    return reply({ message: 'لا يوجد استطلاع رأي نشط حاليًا.' }, 404);
  }

  if (parsed.data.pollId && parsed.data.pollId !== activePoll.id) {
    return reply({ message: 'استطلاع الرأي المحدد لم يعد نشطًا.' }, 409);
  }

  const optionExists = activePoll.options.some((opt) => opt.id === parsed.data.optionId);
  if (!optionExists) {
    return reply({ message: 'الخيار المحدد غير موجود في الاستطلاع.' }, 400);
  }

  // 1. Check cookie first
  const cookiePollId = req.cookies.get('yc_poll_voted')?.value?.trim();
  if (cookiePollId === activePoll.id) {
    return reply({ message: 'لقد قمت بالتصويت في هذا الاستطلاع مسبقًا.' }, 409);
  }

  // 2. Enforce 1 vote per visitor on the server via atomic createDocument
  const ip = extractClientIp(req);
  const ua = req.headers.get('user-agent') || 'unknown';
  const visitorHash = sha256Hex(`${activePoll.id}|${ip}|${ua}`);
  const voteDocPath = `poll_votes/${activePoll.id}_${visitorHash}`;

  try {
    await store.commit([
      {
        type: 'set',
        documentPath: voteDocPath,
        data: {
          pollId: activePoll.id,
          optionId: parsed.data.optionId,
          visitorHash,
          votedAt: new Date().toISOString(),
        },
        currentDocument: { exists: false },
      },
    ]);
  } catch (err) {
    const status = (err as { status?: number })?.status;
    const code = (err as { code?: string })?.code;
    if (status === 409 || code === 'ALREADY_EXISTS') {
      return reply({ message: 'لقد قمت بالتصويت في هذا الاستطلاع مسبقًا.' }, 409);
    }
    return reply({ message: 'تعذّر تسجيل الصوت، يرجى المحاولة مرة أخرى.' }, 503);
  }

  const updatedPoll = {
    ...activePoll,
    totalVotes: activePoll.totalVotes + 1,
    options: activePoll.options.map((opt) =>
      opt.id === parsed.data.optionId ? { ...opt, votes: opt.votes + 1 } : opt
    ),
  };

  const nextPublished: WebsiteConfig = {
    ...currentConfig,
    activePoll: updatedPoll,
  };
  await store.commit([
    {
      type: 'set',
      documentPath: WEBSITE_PUBLISHED_PATH,
      data: nextPublished as unknown as Record<string, unknown>,
    },
  ]);

  // Sync draft poll counts if a draft exists
  try {
    const draftSnap = await store.getDocument<WebsiteConfig>(WEBSITE_DRAFT_PATH);
    if (draftSnap.exists && draftSnap.data && draftSnap.data.activePoll?.id === activePoll.id) {
      await store.commit([
        {
          type: 'set',
          documentPath: WEBSITE_DRAFT_PATH,
          data: {
            ...draftSnap.data,
            activePoll: updatedPoll,
          } as unknown as Record<string, unknown>,
        },
      ]);
    }
  } catch {
    // Non-fatal if draft sync fails
  }

  const res = reply({ ok: true, poll: updatedPoll, message: 'تم تسجيل صوتك بنجاح.' }, 200);
  res.cookies.set('yc_poll_voted', activePoll.id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 180, // 180 days
  });
  return res;
}

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { freshSrs } from '@/lib/srs';
import { newId } from '@/lib/id';
import type { WordbookEntry } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const entries = (await req.json()) as WordbookEntry[];
  if (!Array.isArray(entries)) return NextResponse.json({ error: 'expected an array' }, { status: 400 });

  const own = await prisma.card.findMany({
    where: { ownerId: auth.id, source: 'manual' },
    select: { surface: true },
  });
  const seen = new Set(own.map((c) => c.surface.toLowerCase()));
  let added = 0;

  for (const entry of entries) {
    if (!entry?.surface?.trim()) continue;
    const key = entry.surface.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const id = newId('card-');
    const srs = freshSrs();
    await prisma.card.create({
      data: {
        id,
        surface: entry.surface.trim(),
        translation: entry.translation ?? null,
        phonetic: entry.phonetic ?? null,
        audioUrl: null,
        context: entry.context ?? null,
        source: 'manual',
        ownerId: auth.id,
      },
    });
    await prisma.userCard.create({
      data: {
        userId: auth.id,
        cardId: id,
        due: new Date(srs.due),
        interval: srs.interval,
        ease: srs.ease,
        reps: srs.reps,
        lapses: srs.lapses,
        lastReview: null,
        firstReview: null,
      },
    });
    added += 1;
  }
  return NextResponse.json({ added });
}

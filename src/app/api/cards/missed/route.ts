import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { mergeCards, saveProgress } from '@/lib/server/cards';
import { freshSrs, schedule } from '@/lib/srs';
import { newId, nowIso } from '@/lib/id';
import type { Card } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Upsert a missed word into the caller's own wordbook (lapses++ on repeat). */
export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const entry = (await req.json()) as {
    surface: string;
    translation?: string;
    phonetic?: string;
    context?: string;
  };
  if (!entry.surface?.trim()) {
    return NextResponse.json({ error: 'surface required' }, { status: 400 });
  }

  const key = entry.surface.trim().toLowerCase();
  const own = await prisma.card.findMany({ where: { ownerId: auth.id, source: 'manual' } });
  const progress = await prisma.userCard.findMany({
    where: { userId: auth.id, cardId: { in: own.map((c) => c.id) } },
  });
  const merged = mergeCards(own, progress);
  const existing = merged.find((c) => c.surface.toLowerCase() === key);

  if (existing) {
    const updated = schedule(
      {
        ...existing,
        translation: existing.translation ?? entry.translation,
        phonetic: existing.phonetic ?? entry.phonetic,
        context: existing.context ?? entry.context,
      },
      'again',
    );
    // saveProgress writes progress only; persist the backfilled content fields on the
    // caller's own card, otherwise the translation the user just supplied is lost.
    // `existing` comes from `own`, which is already filtered to ownerId: auth.id.
    await prisma.card.update({
      where: { id: existing.id },
      data: {
        translation: updated.translation ?? null,
        phonetic: updated.phonetic ?? null,
        context: updated.context ?? null,
      },
    });
    const saved = await saveProgress(auth.id, existing.id, updated);
    const row = await prisma.card.findUniqueOrThrow({ where: { id: existing.id } });
    return NextResponse.json(mergeCards([row], [saved])[0]);
  }

  const card: Card = {
    id: newId('card-'),
    surface: entry.surface.trim(),
    translation: entry.translation,
    phonetic: entry.phonetic,
    context: entry.context,
    source: 'manual',
    srs: { ...freshSrs(), lapses: 1 },
    lastReview: nowIso(),
  };
  const row = await prisma.card.create({
    data: {
      id: card.id,
      surface: card.surface,
      translation: card.translation ?? null,
      phonetic: card.phonetic ?? null,
      audioUrl: null,
      context: card.context ?? null,
      source: 'manual',
      ownerId: auth.id,
    },
  });
  const saved = await saveProgress(auth.id, card.id, card);
  return NextResponse.json(mergeCards([row], [saved])[0]);
}

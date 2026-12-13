import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { toCard, fromCard } from '@/lib/server/mappers';
import { freshSrs, schedule } from '@/lib/srs';
import { newId, nowIso } from '@/lib/id';
import type { Card } from '@/types';

export const runtime = 'nodejs';

/** Upsert a missed word into the manual wordbook (lapses++ on repeat). */
export async function POST(req: NextRequest) {
  const entry = (await req.json()) as {
    surface: string;
    translation?: string;
    phonetic?: string;
    context?: string;
    source?: Card['source'];
  };
  if (!entry.surface?.trim()) {
    return NextResponse.json({ error: 'surface required' }, { status: 400 });
  }
  const key = entry.surface.trim().toLowerCase();
  const manual = await prisma.card.findMany({ where: { source: 'manual' } });
  const existing = manual.map(toCard).find((c) => c.surface.toLowerCase() === key);

  if (existing) {
    const merged: Card = {
      ...existing,
      translation: existing.translation ?? entry.translation,
      phonetic: existing.phonetic ?? entry.phonetic,
      context: existing.context ?? entry.context,
    };
    const updated = schedule(merged, 'again');
    const saved = await prisma.card.update({ where: { id: updated.id }, data: fromCard(updated) });
    return NextResponse.json(toCard(saved));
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
  const saved = await prisma.card.create({ data: fromCard(card) });
  return NextResponse.json(toCard(saved));
}
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { fromCard, toCard } from '@/lib/server/mappers';
import { freshSrs } from '@/lib/srs';
import { newId } from '@/lib/id';
import type { Card, WordbookEntry } from '@/types';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const entries = (await req.json()) as WordbookEntry[];
  if (!Array.isArray(entries)) return NextResponse.json({ error: 'expected an array' }, { status: 400 });
  const existing = (await prisma.card.findMany({ where: { source: 'manual' } })).map(toCard);
  const seen = new Set(existing.map((c) => c.surface.toLowerCase()));
  let added = 0;
  for (const entry of entries) {
    if (!entry?.surface?.trim()) continue;
    const key = entry.surface.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const card: Card = {
      id: newId('card-'),
      surface: entry.surface.trim(),
      translation: entry.translation,
      phonetic: entry.phonetic,
      context: entry.context,
      source: 'manual',
      srs: freshSrs(),
    };
    await prisma.card.create({ data: fromCard(card) });
    added += 1;
  }
  return NextResponse.json({ added });
}
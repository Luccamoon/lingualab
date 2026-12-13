import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { toCard, fromCard } from '@/lib/server/mappers';
import { schedule, type Rating } from '@/lib/srs';

export const runtime = 'nodejs';

const RATINGS = new Set(['again', 'hard', 'good', 'easy']);

export async function POST(req: NextRequest) {
  const body = (await req.json()) as { cardId: string; rating?: Rating; correct?: boolean };
  const rating: Rating | undefined =
    body.rating ?? (typeof body.correct === 'boolean' ? (body.correct ? 'good' : 'again') : undefined);
  if (!body.cardId || !rating || !RATINGS.has(rating)) {
    return NextResponse.json({ error: 'cardId and a valid rating required' }, { status: 400 });
  }
  const row = await prisma.card.findUnique({ where: { id: body.cardId } });
  if (!row) return NextResponse.json({ error: 'card not found' }, { status: 404 });
  const updated = schedule(toCard(row), rating);
  const saved = await prisma.card.update({
    where: { id: updated.id },
    // Any first grading marks the card as seen, which is what the daily new-card budget counts.
    data: { ...fromCard(updated), firstReview: row.firstReview ?? new Date() },
  });
  return NextResponse.json(toCard(saved));
}
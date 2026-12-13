import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Review counters since `since` (the client's local midnight):
 * - reviewedToday: ratings in review sessions on cards first seen before today
 *   (typing drills do not count, because they never write review attempts)
 * - newToday: cards that received their first grading today, by any activity
 */
export async function GET(req: NextRequest) {
  const sinceParam = req.nextUrl.searchParams.get('since');
  const since = sinceParam ? new Date(sinceParam) : new Date(new Date().setHours(0, 0, 0, 0));
  if (Number.isNaN(since.getTime())) {
    return NextResponse.json({ error: 'invalid since' }, { status: 400 });
  }

  const sessions = await prisma.session.findMany({ where: { type: 'review' }, select: { id: true } });
  const attempts = sessions.length
    ? await prisma.attempt.findMany({
        where: { sessionId: { in: sessions.map((s) => s.id) }, at: { gte: since } },
        select: { cardId: true },
      })
    : [];

  const cardIds = [...new Set(attempts.map((a) => a.cardId))];
  const cards = cardIds.length
    ? await prisma.card.findMany({ where: { id: { in: cardIds } }, select: { id: true, firstReview: true } })
    : [];
  const firstSeen = new Map(cards.map((c) => [c.id, c.firstReview]));
  const reviewedToday = attempts.filter((a) => {
    const first = firstSeen.get(a.cardId);
    return !first || first < since;
  }).length;

  const newToday = await prisma.card.count({ where: { firstReview: { gte: since } } });

  return NextResponse.json({ reviewedToday, newToday });
}

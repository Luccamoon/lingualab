import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Review counters since the client's local midnight, for one user:
 * - reviewedToday: ratings in that user's review sessions on cards first seen before today
 * - newToday: that user's cards that received their first grading today, by any activity
 */
export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  const sinceParam = req.nextUrl.searchParams.get('since');
  const since = sinceParam ? new Date(sinceParam) : new Date(new Date().setHours(0, 0, 0, 0));
  if (Number.isNaN(since.getTime())) {
    return NextResponse.json({ error: 'invalid since' }, { status: 400 });
  }

  const sessions = await prisma.session.findMany({
    where: { userId: auth.id, type: 'review' },
    select: { id: true },
  });
  const attempts = sessions.length
    ? await prisma.attempt.findMany({
        where: { sessionId: { in: sessions.map((s) => s.id) }, at: { gte: since } },
        select: { cardId: true },
      })
    : [];

  const cardIds = [...new Set(attempts.map((a) => a.cardId))];
  const progress = cardIds.length
    ? await prisma.userCard.findMany({
        where: { userId: auth.id, cardId: { in: cardIds } },
        select: { cardId: true, firstReview: true },
      })
    : [];
  const firstSeen = new Map(progress.map((p) => [p.cardId, p.firstReview]));
  const reviewedToday = attempts.filter((a) => {
    const first = firstSeen.get(a.cardId);
    return !first || first < since;
  }).length;

  const newToday = await prisma.userCard.count({
    where: { userId: auth.id, firstReview: { gte: since } },
  });

  return NextResponse.json({ reviewedToday, newToday });
}

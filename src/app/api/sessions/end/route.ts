import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { toAttempt, toSession } from '@/lib/server/mappers';
import { aggregate } from '@/lib/typing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const { sessionId } = (await req.json()) as { sessionId: string };
  const row = await prisma.session.findFirst({ where: { id: sessionId, userId: auth.id } });
  if (!row) return NextResponse.json({ error: 'session not found' }, { status: 404 });
  const attempts = (await prisma.attempt.findMany({ where: { sessionId } })).map(toAttempt);

  // Speaking and writing log turns, not right/wrong answers, so they carry no
  // accuracy or WPM; reporting 100% would inflate the dashboard averages.
  const unscored = row.type === 'speaking' || row.type === 'writing';

  const stats = unscored
    ? { wpm: undefined, accuracy: undefined, seen: attempts.length, correct: attempts.length }
    : row.type === 'review'
      ? {
          wpm: undefined,
          accuracy:
            attempts.length === 0
              ? 100
              : Math.round((attempts.filter((a) => a.correct).length / attempts.length) * 100),
          seen: attempts.length,
          correct: attempts.filter((a) => a.correct).length,
        }
      : aggregate(attempts);

  const saved = await prisma.session.update({
    where: { id: sessionId },
    data: {
      endedAt: new Date(),
      wpm: stats.wpm ?? null,
      accuracy: stats.accuracy ?? null,
      seen: stats.seen,
      correct: stats.correct,
    },
  });
  return NextResponse.json(toSession(saved));
}
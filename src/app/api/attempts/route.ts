import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { fromAttempt, toAttempt } from '@/lib/server/mappers';
import type { Attempt } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const sessionId = req.nextUrl.searchParams.get('sessionId');

  const ownSessions = await prisma.session.findMany({
    where: { userId: auth.id },
    select: { id: true },
  });
  const ownIds = ownSessions.map((s) => s.id);
  if (sessionId && !ownIds.includes(sessionId)) {
    return NextResponse.json({ error: 'session not found' }, { status: 404 });
  }

  const rows = await prisma.attempt.findMany({
    // `||`, not `??`: an empty `?sessionId=` must fall back to the caller's own
    // sessions, otherwise the query matches every attempt stored with ''.
    where: { sessionId: sessionId || { in: ownIds } },
    orderBy: { at: 'asc' },
  });
  return NextResponse.json(rows.map(toAttempt));
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const attempt = (await req.json()) as Attempt;
  const session = await prisma.session.findFirst({
    where: { id: attempt.sessionId, userId: auth.id },
    select: { id: true },
  });
  if (!session) return NextResponse.json({ error: 'session not found' }, { status: 404 });
  const row = await prisma.attempt.create({ data: fromAttempt(attempt) });
  return NextResponse.json(toAttempt(row));
}
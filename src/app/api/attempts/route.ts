import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { fromAttempt, toAttempt } from '@/lib/server/mappers';
import type { Attempt } from '@/types';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get('sessionId');
  const rows = await prisma.attempt.findMany({
    where: sessionId ? { sessionId } : undefined,
    orderBy: { at: 'asc' },
  });
  return NextResponse.json(rows.map(toAttempt));
}

export async function POST(req: NextRequest) {
  const attempt = (await req.json()) as Attempt;
  const row = await prisma.attempt.create({ data: fromAttempt(attempt) });
  return NextResponse.json(toAttempt(row));
}
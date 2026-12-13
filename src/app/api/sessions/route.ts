import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { fromSession, toSession } from '@/lib/server/mappers';
import type { Session } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const rows = await prisma.session.findMany({
    where: { userId: auth.id },
    orderBy: { startedAt: 'desc' },
  });
  return NextResponse.json(rows.map(toSession));
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const session = (await req.json()) as Session;
  const row = await prisma.session.create({ data: { ...fromSession(session), userId: auth.id } });
  return NextResponse.json(toSession(row));
}
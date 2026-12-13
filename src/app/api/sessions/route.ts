import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { fromSession, toSession } from '@/lib/server/mappers';
import type { Session } from '@/types';

export const runtime = 'nodejs';
// Next 14 caches GET handlers that never read the request; this one must run per request.
export const dynamic = 'force-dynamic';

export async function GET() {
  const rows = await prisma.session.findMany({ orderBy: { startedAt: 'desc' } });
  return NextResponse.json(rows.map(toSession));
}

export async function POST(req: NextRequest) {
  const session = (await req.json()) as Session;
  const row = await prisma.session.create({ data: fromSession(session) });
  return NextResponse.json(toSession(row));
}
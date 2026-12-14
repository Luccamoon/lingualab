import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { ensureSeeded } from '@/lib/server/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Per-deck card counts. The deck picker only needs the numbers, and downloading
 * every card to count them on the client made the first paint of the drill page
 * pay for the whole library.
 */
export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  await ensureSeeded();
  const rows = await prisma.card.groupBy({
    by: ['source'],
    where: { OR: [{ ownerId: null }, { ownerId: auth.id }] },
    _count: { _all: true },
  });
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.source] = row._count._all;
  return NextResponse.json(counts);
}

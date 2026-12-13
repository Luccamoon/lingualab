import { NextRequest, NextResponse } from 'next/server';
import { authOr401 } from '@/lib/server/http';
import { gradeUserCard } from '@/lib/server/cards';
import type { Rating } from '@/lib/srs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATINGS = new Set(['again', 'hard', 'good', 'easy']);

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const body = (await req.json()) as { cardId: string; rating?: Rating; correct?: boolean };
  const rating: Rating | undefined =
    body.rating ?? (typeof body.correct === 'boolean' ? (body.correct ? 'good' : 'again') : undefined);
  if (!body.cardId || !rating || !RATINGS.has(rating)) {
    return NextResponse.json({ error: 'cardId and a valid rating required' }, { status: 400 });
  }
  const card = await gradeUserCard(auth.id, body.cardId, rating);
  if (!card) return NextResponse.json({ error: 'card not found' }, { status: 404 });
  return NextResponse.json(card);
}

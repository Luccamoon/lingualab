import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { ensureSeeded } from '@/lib/server/seed';
import { authOr401 } from '@/lib/server/http';
import { listCards, mergeCards, saveProgress } from '@/lib/server/cards';
import type { Card } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  await ensureSeeded();
  const source = req.nextUrl.searchParams.get('source') ?? undefined;
  return NextResponse.json(await listCards(auth.id, source));
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const card = (await req.json()) as Card;
  const row = await prisma.card.create({
    data: {
      id: card.id,
      surface: card.surface,
      translation: card.translation ?? null,
      phonetic: card.phonetic ?? null,
      audioUrl: card.audioUrl ?? null,
      context: card.context ?? null,
      source: card.source,
      ownerId: auth.id,
    },
  });
  const progress = await saveProgress(auth.id, row.id, card);
  return NextResponse.json(mergeCards([row], [progress])[0]);
}

export async function PUT(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const card = (await req.json()) as Card;
  const row = await prisma.card.findUnique({ where: { id: card.id } });
  if (!row) return NextResponse.json({ error: 'card not found' }, { status: 404 });
  if (row.ownerId !== auth.id) {
    return NextResponse.json({ error: 'Built-in deck cards are read-only.' }, { status: 403 });
  }
  const updated = await prisma.card.update({
    where: { id: card.id },
    data: {
      surface: card.surface,
      translation: card.translation ?? null,
      phonetic: card.phonetic ?? null,
      audioUrl: card.audioUrl ?? null,
      context: card.context ?? null,
      source: card.source,
    },
  });
  const progress = await saveProgress(auth.id, card.id, card);
  return NextResponse.json(mergeCards([updated], [progress])[0]);
}

export async function DELETE(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const row = await prisma.card.findUnique({ where: { id } });
  if (!row) return NextResponse.json({ error: 'card not found' }, { status: 404 });
  if (row.ownerId !== auth.id) {
    return NextResponse.json({ error: 'Built-in deck cards cannot be deleted.' }, { status: 403 });
  }
  await prisma.card.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}

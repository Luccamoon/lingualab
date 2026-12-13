import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { ensureSeeded } from '@/lib/server/seed';
import { fromCard, toCard } from '@/lib/server/mappers';
import type { Card } from '@/types';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  await ensureSeeded();
  const source = req.nextUrl.searchParams.get('source');
  const rows = await prisma.card.findMany({
    where: source ? { source } : undefined,
    orderBy: { due: 'asc' },
  });
  return NextResponse.json(rows.map(toCard));
}

export async function POST(req: NextRequest) {
  const card = (await req.json()) as Card;
  const row = await prisma.card.create({ data: fromCard(card) });
  return NextResponse.json(toCard(row));
}

export async function PUT(req: NextRequest) {
  const card = (await req.json()) as Card;
  const row = await prisma.card.update({ where: { id: card.id }, data: fromCard(card) });
  return NextResponse.json(toCard(row));
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  await prisma.card.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
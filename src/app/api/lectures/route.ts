import { NextRequest, NextResponse } from 'next/server';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { toLecture } from '@/lib/server/mappers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const id = req.nextUrl.searchParams.get('id');
  if (id) {
    const row = await prisma.lecture.findFirst({
      where: { id, userId: auth.id },
      include: { segments: true },
    });
    if (!row) return NextResponse.json({ error: 'lecture not found' }, { status: 404 });
    return NextResponse.json(toLecture(row));
  }
  const rows = await prisma.lecture.findMany({
    where: { userId: auth.id },
    include: { segments: true },
    orderBy: { createdAt: 'desc' },
  });
  return NextResponse.json(rows.map(toLecture));
}

/** Rename a lecture. */
export async function PUT(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const body = (await req.json()) as { id?: string; title?: string };
  if (!body.id || !body.title?.trim()) {
    return NextResponse.json({ error: 'id and title required' }, { status: 400 });
  }
  const exists = await prisma.lecture.findFirst({
    where: { id: body.id, userId: auth.id },
    select: { id: true },
  });
  if (!exists) return NextResponse.json({ error: 'lecture not found' }, { status: 404 });
  const row = await prisma.lecture.update({
    where: { id: body.id },
    data: { title: body.title.trim() },
    include: { segments: true },
  });
  return NextResponse.json(toLecture(row));
}

/** Delete a lecture (segments cascade) and its uploaded audio file, if any. */
export async function DELETE(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const row = await prisma.lecture.findFirst({ where: { id, userId: auth.id } });
  if (!row) return NextResponse.json({ error: 'lecture not found' }, { status: 404 });

  await prisma.lecture.delete({ where: { id } });

  // Best-effort cleanup of the stored audio (only bare filenames under uploads).
  if (row.audioUrl?.startsWith('/api/audio/')) {
    const name = row.audioUrl.slice('/api/audio/'.length);
    if (/^[\w.-]+$/.test(name) && !name.includes('..')) {
      await unlink(path.join(UPLOAD_DIR, name)).catch(() => {});
    }
  }
  return NextResponse.json({ ok: true });
}

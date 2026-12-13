import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');

export async function GET(req: NextRequest, { params }: { params: { name: string } }) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  // Prevent path traversal: only a bare filename is allowed.
  const name = params.name;
  if (!/^[\w.-]+$/.test(name) || name.includes('..')) {
    return NextResponse.json({ error: 'invalid name' }, { status: 400 });
  }

  // The file must belong to one of this user's lectures.
  const owner = await prisma.lecture.findFirst({
    where: { userId: auth.id, audioUrl: `/api/audio/${name}` },
    select: { id: true },
  });
  if (!owner) return NextResponse.json({ error: 'audio not found' }, { status: 404 });

  try {
    const buffer = await readFile(path.join(UPLOAD_DIR, name));
    const ext = path.extname(name).toLowerCase();
    const mime =
      ext === '.mp3' ? 'audio/mpeg' : ext === '.wav' ? 'audio/wav' : ext === '.webm' ? 'audio/webm' : 'application/octet-stream';
    return new NextResponse(new Uint8Array(buffer), {
      headers: { 'Content-Type': mime, 'Cache-Control': 'private, max-age=3600' },
    });
  } catch {
    return NextResponse.json({ error: 'audio not found' }, { status: 404 });
  }
}

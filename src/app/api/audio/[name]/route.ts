import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');

/** Parse a single-range `Range: bytes=...` header against a known file size. */
function parseRange(header: string, total: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, first, last] = match;
  if (first === '' && last === '') return null;
  if (first === '') {
    // Suffix range: the last N bytes.
    const suffix = Number(last);
    if (!Number.isFinite(suffix) || suffix <= 0 || total === 0) return null;
    return { start: Math.max(0, total - suffix), end: total - 1 };
  }
  const start = Number(first);
  const end = last === '' ? total - 1 : Math.min(Number(last), total - 1);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) return null;
  return { start, end };
}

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

  let buffer: Buffer;
  try {
    buffer = await readFile(path.join(UPLOAD_DIR, name));
  } catch {
    return NextResponse.json({ error: 'audio not found' }, { status: 404 });
  }

  const ext = path.extname(name).toLowerCase();
  const mime =
    ext === '.mp3' ? 'audio/mpeg' : ext === '.wav' ? 'audio/wav' : ext === '.webm' ? 'audio/webm' : 'application/octet-stream';
  const total = buffer.byteLength;
  const headers: Record<string, string> = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
  };

  // The dictation player seeks inside the file, which an <audio> element can only do
  // when the server answers range requests. Without them the whole upload has to be
  // downloaded before playback can start at all.
  const rangeHeader = req.headers.get('range');
  if (!rangeHeader) {
    return new NextResponse(new Uint8Array(buffer), {
      headers: { ...headers, 'Content-Length': String(total) },
    });
  }

  const range = parseRange(rangeHeader, total);
  if (!range) {
    return new NextResponse(null, {
      status: 416,
      headers: { ...headers, 'Content-Range': `bytes */${total}` },
    });
  }

  const chunk = buffer.subarray(range.start, range.end + 1);
  return new NextResponse(new Uint8Array(chunk), {
    status: 206,
    headers: {
      ...headers,
      'Content-Range': `bytes ${range.start}-${range.end}/${total}`,
      'Content-Length': String(chunk.byteLength),
    },
  });
}

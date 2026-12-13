import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const runtime = 'nodejs';

const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');

export async function GET(_req: NextRequest, { params }: { params: { name: string } }) {
  // Prevent path traversal: only a bare filename is allowed.
  const name = params.name;
  if (!/^[\w.-]+$/.test(name) || name.includes('..')) {
    return NextResponse.json({ error: 'invalid name' }, { status: 400 });
  }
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
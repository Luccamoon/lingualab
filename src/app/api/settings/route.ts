import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { toSetting } from '@/lib/server/mappers';

export const runtime = 'nodejs';
// Next 14 caches GET handlers that never read the request; this one must run per request.
export const dynamic = 'force-dynamic';

export async function GET() {
  const rows = await prisma.setting.findMany();
  return NextResponse.json(rows.map(toSetting));
}

export async function PUT(req: NextRequest) {
  const { key, value } = (await req.json()) as { key: string; value: unknown };
  if (!key) return NextResponse.json({ error: 'key required' }, { status: 400 });
  const serialized = JSON.stringify(value);
  const row = await prisma.setting.upsert({
    where: { key },
    update: { value: serialized },
    create: { key, value: serialized },
  });
  return NextResponse.json(toSetting(row));
}
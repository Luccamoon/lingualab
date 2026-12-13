import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { toSetting } from '@/lib/server/mappers';
import { newId } from '@/lib/id';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const rows = await prisma.userSetting.findMany({ where: { userId: auth.id } });
  return NextResponse.json(rows.map(toSetting));
}

export async function PUT(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const { key, value } = (await req.json()) as { key: string; value: unknown };
  if (!key) return NextResponse.json({ error: 'key required' }, { status: 400 });
  const serialized = JSON.stringify(value);
  const row = await prisma.userSetting.upsert({
    where: { userId_key: { userId: auth.id, key } },
    update: { value: serialized },
    create: { id: newId('set-'), userId: auth.id, key, value: serialized },
  });
  return NextResponse.json(toSetting(row));
}

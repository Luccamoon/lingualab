import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { toCard, toSession, toAttempt, toLecture, toSetting, fromCard, fromSession, fromAttempt } from '@/lib/server/mappers';
import type { Backup } from '@/db/backup';

export const runtime = 'nodejs';
// Next 14 caches GET handlers that never read the request; an export must never be a build-time snapshot.
export const dynamic = 'force-dynamic';

export async function GET() {
  const [cards, sessions, attempts, lectures, settings] = await Promise.all([
    prisma.card.findMany(),
    prisma.session.findMany(),
    prisma.attempt.findMany(),
    prisma.lecture.findMany({ include: { segments: true } }),
    prisma.setting.findMany(),
  ]);
  const backup: Backup = {
    app: 'lingualab',
    version: 1,
    exportedAt: new Date().toISOString(),
    cards: cards.map(toCard),
    sessions: sessions.map(toSession),
    attempts: attempts.map(toAttempt),
    lectures: lectures.map(toLecture),
    settings: settings.map(toSetting),
  };
  return NextResponse.json(backup);
}

export async function POST(req: NextRequest) {
  const backup = (await req.json()) as Backup;
  if (backup.app !== 'lingualab' || backup.version !== 1) {
    return NextResponse.json({ error: 'not a valid LinguaLab v1 backup' }, { status: 400 });
  }
  await prisma.$transaction(async (tx) => {
    await tx.segment.deleteMany();
    await tx.lecture.deleteMany();
    await tx.attempt.deleteMany();
    await tx.session.deleteMany();
    await tx.card.deleteMany();
    await tx.setting.deleteMany();
    if (backup.cards.length) await tx.card.createMany({ data: backup.cards.map(fromCard) });
    if (backup.sessions.length) await tx.session.createMany({ data: backup.sessions.map(fromSession) });
    if (backup.attempts.length) await tx.attempt.createMany({ data: backup.attempts.map(fromAttempt) });
    for (const lec of backup.lectures) {
      await tx.lecture.create({
        data: {
          id: lec.id,
          title: lec.title,
          audioUrl: lec.audioUrl ?? null,
          createdAt: new Date(),
          segments: {
            create: lec.transcript.map((s, i) => ({
              id: `${lec.id}-seg-${i}`,
              order: i,
              start: s.start,
              end: s.end,
              text: s.text,
            })),
          },
        },
      });
    }
    if (backup.settings.length) {
      await tx.setting.createMany({
        data: backup.settings.map((s) => ({ key: s.key, value: JSON.stringify(s.value) })),
      });
    }
  });
  return NextResponse.json({ ok: true });
}
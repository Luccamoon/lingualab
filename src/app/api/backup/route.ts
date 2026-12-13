import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { toCard, toSession, toAttempt, toLecture, toSetting } from '@/lib/server/mappers';
import { newId } from '@/lib/id';
import type { Backup, BackupProgress } from '@/db/backup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  const [ownCards, progress, sessions, lectures, settings] = await Promise.all([
    prisma.card.findMany({ where: { ownerId: auth.id } }),
    prisma.userCard.findMany({ where: { userId: auth.id } }),
    prisma.session.findMany({ where: { userId: auth.id } }),
    prisma.lecture.findMany({ where: { userId: auth.id }, include: { segments: true } }),
    prisma.userSetting.findMany({ where: { userId: auth.id } }),
  ]);
  const sessionIds = sessions.map((s) => s.id);
  const attempts = sessionIds.length
    ? await prisma.attempt.findMany({ where: { sessionId: { in: sessionIds } } })
    : [];

  const byCard = new Map(progress.map((p) => [p.cardId, p]));
  const backup: Backup = {
    app: 'lingualab',
    version: 2,
    exportedAt: new Date().toISOString(),
    cards: ownCards.map((row) => {
      const p = byCard.get(row.id);
      return toCard({
        ...row,
        due: p?.due ?? new Date(),
        interval: p?.interval ?? 0,
        ease: p?.ease ?? 2.5,
        reps: p?.reps ?? 0,
        lapses: p?.lapses ?? 0,
        lastReview: p?.lastReview ?? null,
        firstReview: p?.firstReview ?? null,
      });
    }),
    progress: progress.map((p): BackupProgress => ({
      cardId: p.cardId,
      srs: {
        due: p.due.toISOString(),
        interval: p.interval,
        ease: p.ease,
        reps: p.reps,
        lapses: p.lapses,
      },
      lastReview: p.lastReview?.toISOString(),
      firstReview: p.firstReview?.toISOString(),
    })),
    sessions: sessions.map(toSession),
    attempts: attempts.map(toAttempt),
    lectures: lectures.map(toLecture),
    settings: settings.map(toSetting),
  };
  return NextResponse.json(backup);
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  const backup = (await req.json()) as Backup;
  if (backup.app !== 'lingualab' || backup.version !== 2) {
    return NextResponse.json({ error: 'not a valid LinguaLab v2 backup' }, { status: 400 });
  }

  await prisma.$transaction(async (tx) => {
    // Wipe ONLY this user's rows. Shared deck cards and other users are never touched.
    const ownSessions = await tx.session.findMany({ where: { userId: auth.id }, select: { id: true } });
    await tx.attempt.deleteMany({ where: { sessionId: { in: ownSessions.map((s) => s.id) } } });
    await tx.session.deleteMany({ where: { userId: auth.id } });
    await tx.lecture.deleteMany({ where: { userId: auth.id } });
    await tx.userSetting.deleteMany({ where: { userId: auth.id } });
    await tx.userCard.deleteMany({ where: { userId: auth.id } });
    await tx.card.deleteMany({ where: { ownerId: auth.id } });

    for (const c of backup.cards) {
      await tx.card.create({
        data: {
          id: c.id,
          surface: c.surface,
          translation: c.translation ?? null,
          phonetic: c.phonetic ?? null,
          audioUrl: c.audioUrl ?? null,
          context: c.context ?? null,
          source: c.source,
          ownerId: auth.id,
        },
      });
    }

    // One query for the cards that exist, then a single batched insert: a per-row
    // findUnique + create would be ~2450 round trips for a 1227-row account and blow
    // Prisma's default 5s interactive-transaction timeout.
    const progressRows = backup.progress;
    const existingCards = progressRows.length
      ? await tx.card.findMany({
          where: { id: { in: progressRows.map((p) => p.cardId) } },
          select: { id: true },
        })
      : [];
    const existingIds = new Set(existingCards.map((c) => c.id));
    const rows = progressRows.filter((p) => existingIds.has(p.cardId));
    if (rows.length) {
      await tx.userCard.createMany({
        data: rows.map((p) => ({
          userId: auth.id,
          cardId: p.cardId,
          due: new Date(p.srs.due),
          interval: p.srs.interval,
          ease: p.srs.ease,
          reps: p.srs.reps,
          lapses: p.srs.lapses,
          lastReview: p.lastReview ? new Date(p.lastReview) : null,
          firstReview: p.firstReview ? new Date(p.firstReview) : null,
        })),
      });
    }

    for (const s of backup.sessions) {
      await tx.session.create({
        data: {
          id: s.id,
          userId: auth.id,
          type: s.type,
          startedAt: new Date(s.startedAt),
          endedAt: s.endedAt ? new Date(s.endedAt) : null,
          wpm: s.metrics.wpm ?? null,
          accuracy: s.metrics.accuracy ?? null,
          seen: s.metrics.seen,
          correct: s.metrics.correct,
        },
      });
    }

    // Attempts carry no foreign key to Session, so a crafted backup could otherwise
    // write rows into another user's sessions. Only accept the sessions this import
    // just created; anything else is dropped.
    const importedSessionIds = new Set(backup.sessions.map((s) => s.id));
    for (const a of backup.attempts) {
      if (!importedSessionIds.has(a.sessionId)) continue;
      await tx.attempt.create({
        data: { ...a, at: new Date(a.at) },
      });
    }

    for (const lec of backup.lectures) {
      await tx.lecture.create({
        data: {
          id: lec.id,
          userId: auth.id,
          title: lec.title,
          audioUrl: lec.audioUrl ?? null,
          createdAt: new Date(),
          segments: {
            create: lec.transcript.map((s, i) => ({
              id: newId('seg-'),
              order: i,
              start: s.start,
              end: s.end,
              text: s.text,
            })),
          },
        },
      });
    }

    for (const s of backup.settings) {
      await tx.userSetting.create({
        data: { id: newId('set-'), userId: auth.id, key: s.key, value: JSON.stringify(s.value) },
      });
    }
  });

  return NextResponse.json({ ok: true });
}

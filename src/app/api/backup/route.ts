import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { toCard, toSession, toAttempt, toLecture, toSetting } from '@/lib/server/mappers';
import { newId } from '@/lib/id';
import { validateBackup, type Backup, type BackupProgress } from '@/lib/backup-validate';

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

/** Rows per table one import may carry. Above these the body is refused as abusive. */
const IMPORT_CAPS = { cards: 5000, sessions: 5000, attempts: 50000, lectures: 500, settings: 500 } as const;

/** The whole JSON body one import may carry; the row caps above bound a legal file. */
const MAX_BACKUP_BYTES = 16 * 1024 * 1024;

class BodyTooLargeError extends Error {}

/** Read and parse the body without buffering more than the cap. */
async function readCappedJson(req: NextRequest, max: number): Promise<unknown> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > max) throw new BodyTooLargeError();
  if (!req.body) throw new Error('empty body');
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  let payload: unknown;
  try {
    payload = await readCappedJson(req, MAX_BACKUP_BYTES);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return NextResponse.json({ error: 'Backup is too large to import.' }, { status: 413 });
    }
    return NextResponse.json({ error: 'Backup is not valid JSON.' }, { status: 400 });
  }

  // Structure is checked before anything is written, so a hand-edited file answers 400
  // instead of failing halfway through the transaction with an opaque 500.
  let backup: Backup;
  try {
    backup = validateBackup(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid backup.' },
      { status: 400 },
    );
  }
  // Reject an oversized body before the transaction opens, so a legal-looking but huge
  // file fails with a 400 instead of an opaque 500 halfway through the writes.
  const oversized = (Object.keys(IMPORT_CAPS) as (keyof typeof IMPORT_CAPS)[]).find(
    (table) => (backup[table]?.length ?? 0) > IMPORT_CAPS[table],
  );
  if (oversized) {
    return NextResponse.json({ error: 'Backup is too large to import.' }, { status: 400 });
  }

  // Batched inserts plus a raised timeout: a 5000-card / 50000-attempt account is legal,
  // and one row per statement would blow Prisma's default 5s interactive transaction.
  await prisma.$transaction(
    async (tx) => {
      // Wipe ONLY this user's rows. Shared deck cards and other users are never touched.
      const ownSessions = await tx.session.findMany({ where: { userId: auth.id }, select: { id: true } });
      await tx.attempt.deleteMany({ where: { sessionId: { in: ownSessions.map((s) => s.id) } } });
      await tx.session.deleteMany({ where: { userId: auth.id } });
      await tx.lecture.deleteMany({ where: { userId: auth.id } });
      await tx.userSetting.deleteMany({ where: { userId: auth.id } });
      await tx.userCard.deleteMany({ where: { userId: auth.id } });
      await tx.card.deleteMany({ where: { ownerId: auth.id } });

      if (backup.cards.length) {
        await tx.card.createMany({
          data: backup.cards.map((c) => ({
            id: c.id,
            surface: c.surface,
            translation: c.translation ?? null,
            phonetic: c.phonetic ?? null,
            audioUrl: c.audioUrl ?? null,
            context: c.context ?? null,
            source: c.source,
            ownerId: auth.id,
          })),
        });
      }

      // One query for the cards that exist, then a single batched insert: a per-row
      // findUnique + create would be ~2450 round trips for a 1227-row account.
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

      if (backup.sessions.length) {
        await tx.session.createMany({
          data: backup.sessions.map((s) => ({
            id: s.id,
            userId: auth.id,
            type: s.type,
            startedAt: new Date(s.startedAt),
            endedAt: s.endedAt ? new Date(s.endedAt) : null,
            wpm: s.metrics.wpm ?? null,
            accuracy: s.metrics.accuracy ?? null,
            seen: s.metrics.seen,
            correct: s.metrics.correct,
          })),
        });
      }

      // Attempts carry no foreign key to Session, so a crafted backup could otherwise
      // write rows into another user's sessions. Only accept the sessions this import
      // just created; anything else is dropped before the batch goes in.
      const importedSessionIds = new Set(backup.sessions.map((s) => s.id));
      const attemptRows = backup.attempts.filter((a) => importedSessionIds.has(a.sessionId));
      if (attemptRows.length) {
        await tx.attempt.createMany({
          data: attemptRows.map((a) => ({ ...a, at: new Date(a.at) })),
        });
      }

      // Lectures stay one create each because the row itself is the parent of its
      // segments; the segments go in as one batch instead of one insert per line.
      for (const lec of backup.lectures) {
        await tx.lecture.create({
          data: {
            id: lec.id,
            userId: auth.id,
            title: lec.title,
            // Never trust the incoming link: the backup carries no audio, so the file
            // may be missing on this machine, and the audio route decides ownership by
            // asking whether one of the caller's lectures points at the file name. An
            // imported link could therefore read another user's upload. Dropping it
            // keeps the player on its speech fallback instead of a 404.
            audioUrl: null,
            createdAt: new Date(),
          },
        });
        if (lec.transcript.length) {
          await tx.segment.createMany({
            data: lec.transcript.map((s, i) => ({
              id: newId('seg-'),
              lectureId: lec.id,
              order: i,
              start: s.start,
              end: s.end,
              text: s.text,
            })),
          });
        }
      }

      if (backup.settings.length) {
        await tx.userSetting.createMany({
          data: backup.settings.map((s) => ({
            id: newId('set-'),
            userId: auth.id,
            key: s.key,
            value: JSON.stringify(s.value),
          })),
        });
      }
    },
    { timeout: 60_000, maxWait: 30_000 },
  );

  return NextResponse.json({ ok: true });
}

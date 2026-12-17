// scripts/migrate-multiuser.mjs
// Three-phase migration to the multi-user schema.
//   --snapshot  read the OLD schema and dump every row we must re-home
//   --apply     (after the phase-A db push) create the legacy owner and re-home rows
//   --verify    compare the snapshot with the database; exits non-zero on any drift
// Never run --snapshot after schema.prisma has been changed.
import { PrismaClient } from '@prisma/client';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const prisma = new PrismaClient();
const SNAPSHOT = path.join('prisma', 'migration-snapshot.json');
const LEGACY_ID = 'legacy-owner';
const SEED_SOURCES = new Set(['awl', 'business', 'cs-term', 'ielts']);

const mode = ['--snapshot', '--apply', '--verify'].find((m) => process.argv.includes(m));
if (!mode) {
  console.error('Usage: node scripts/migrate-multiuser.mjs --snapshot | --apply | --verify');
  process.exit(1);
}

if (mode === '--snapshot') {
  const [cards, sessions, attempts, lectures, settings] = await Promise.all([
    prisma.card.findMany(),
    prisma.session.findMany(),
    prisma.attempt.findMany(),
    prisma.lecture.findMany({ include: { segments: true } }),
    prisma.setting.findMany(),
  ]);
  await writeFile(SNAPSHOT, JSON.stringify({ cards, sessions, attempts, lectures, settings }, null, 2));
  console.log(
    `snapshot: cards=${cards.length} sessions=${sessions.length} attempts=${attempts.length} lectures=${lectures.length} settings=${settings.length}`,
  );
}

if (mode === '--apply') {
  const snap = JSON.parse(await readFile(SNAPSHOT, 'utf8'));
  // The production run re-homes 1227 cards and 25 sessions through one transaction with
  // several writes per row; Prisma's default 5s interactive timeout would abort it.
  await prisma.$transaction(async (tx) => {
    await tx.user.upsert({
      where: { id: LEGACY_ID },
      update: {},
      create: { id: LEGACY_ID, username: 'Legacy Owner', passwordHash: '!disabled' },
    });

    for (const c of snap.cards) {
      await tx.userCard.upsert({
        where: { userId_cardId: { userId: LEGACY_ID, cardId: c.id } },
        update: {},
        create: {
          userId: LEGACY_ID,
          cardId: c.id,
          due: new Date(c.due),
          interval: c.interval,
          ease: c.ease,
          reps: c.reps,
          lapses: c.lapses,
          lastReview: c.lastReview ? new Date(c.lastReview) : null,
          firstReview: c.firstReview ? new Date(c.firstReview) : null,
        },
      });
      if (!SEED_SOURCES.has(c.source)) {
        await tx.card.update({ where: { id: c.id }, data: { ownerId: LEGACY_ID } });
      }
    }

    for (const s of snap.sessions) {
      await tx.session.update({ where: { id: s.id }, data: { userId: LEGACY_ID } });
    }
    for (const l of snap.lectures) {
      await tx.lecture.update({ where: { id: l.id }, data: { userId: LEGACY_ID } });
    }
    for (const s of snap.settings) {
      if (s.key === 'seeded-v1') continue;
      await tx.userSetting.upsert({
        where: { userId_key: { userId: LEGACY_ID, key: s.key } },
        update: { value: s.value },
        create: { id: `set-${LEGACY_ID}-${s.key}`, userId: LEGACY_ID, key: s.key, value: s.value },
      });
    }
  }, { timeout: 120_000, maxWait: 30_000 });
  console.log('apply: done');
}

if (mode === '--verify') {
  const snap = JSON.parse(await readFile(SNAPSHOT, 'utf8'));
  const issues = [];
  const compare = (label, actual, expected) => {
    if (actual !== expected) issues.push(`${label}: snapshot=${expected} db=${actual}`);
  };

  const [dbCards, dbProgress, sessions, attempts, lectures, settings] = await Promise.all([
    prisma.card.findMany({ select: { id: true, surface: true, ownerId: true } }),
    prisma.userCard.findMany({ where: { userId: LEGACY_ID }, select: { cardId: true, reps: true, interval: true } }),
    prisma.session.count({ where: { userId: LEGACY_ID } }),
    prisma.attempt.count({ where: { sessionId: { in: snap.sessions.map((s) => s.id) } } }),
    prisma.lecture.count({ where: { userId: LEGACY_ID } }),
    prisma.userSetting.count({ where: { userId: LEGACY_ID } }),
  ]);

  const cardsById = new Map(dbCards.map((card) => [card.id, card]));
  const progressByCard = new Map(dbProgress.map((p) => [p.cardId, p]));
  const sharedExpected = snap.cards.filter((c) => SEED_SOURCES.has(c.source)).length;

  compare('cards', dbCards.length, snap.cards.length);
  compare('shared cards', dbCards.filter((c) => c.ownerId === null).length, sharedExpected);
  compare('legacy-owned cards', dbCards.filter((c) => c.ownerId === LEGACY_ID).length, snap.cards.length - sharedExpected);
  compare('progress rows', dbProgress.length, snap.cards.length);
  compare('sessions', sessions, snap.sessions.length);
  compare('attempts', attempts, snap.attempts.length);
  compare('lectures', lectures, snap.lectures.length);
  compare('settings', settings, snap.settings.filter((s) => s.key !== 'seeded-v1').length);

  // Counts alone would pass even if two rows had been swapped, so the fields the
  // migration rewrites are compared row by row: card text, its owner, and the progress
  // numbers that carry the user's review history.
  for (const card of snap.cards) {
    const row = cardsById.get(card.id);
    if (!row) {
      issues.push(`card ${card.id}: missing from the database`);
      continue;
    }
    if (row.surface !== card.surface) {
      issues.push(`card ${card.id}: surface snapshot=${card.surface} db=${row.surface}`);
    }
    const expectedOwner = SEED_SOURCES.has(card.source) ? null : LEGACY_ID;
    if (row.ownerId !== expectedOwner) {
      issues.push(`card ${card.id}: ownerId snapshot=${expectedOwner} db=${row.ownerId}`);
    }
    const progress = progressByCard.get(card.id);
    if (!progress) {
      issues.push(`card ${card.id}: no progress row for ${LEGACY_ID}`);
      continue;
    }
    if (progress.reps !== card.reps) {
      issues.push(`card ${card.id}: reps snapshot=${card.reps} db=${progress.reps}`);
    }
    if (progress.interval !== card.interval) {
      issues.push(`card ${card.id}: interval snapshot=${card.interval} db=${progress.interval}`);
    }
  }

  if (issues.length) {
    console.error(`verify: ${issues.length} mismatch(es)`);
    for (const line of issues.slice(0, 20)) console.error(`  ${line}`);
    if (issues.length > 20) console.error(`  ... and ${issues.length - 20} more`);
    await prisma.$disconnect();
    process.exit(1);
  }

  console.log(
    `verify: OK cards=${dbCards.length} shared=${sharedExpected} progress=${dbProgress.length} sessions=${sessions} attempts=${attempts} lectures=${lectures} settings=${settings}`,
  );
}

await prisma.$disconnect();

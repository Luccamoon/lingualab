// scripts/migrate-multiuser.mjs
// Three-phase migration to the multi-user schema.
//   --snapshot  read the OLD schema and dump every row we must re-home
//   --apply     (after the phase-A db push) create the legacy owner and re-home rows
//   --verify    print row counts so the result can be checked
// Never run --snapshot after schema.prisma has been changed.
import { PrismaClient } from '@prisma/client';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const prisma = new PrismaClient();
const SNAPSHOT = path.join('prisma', 'migration-snapshot.json');
const LEGACY_ID = 'legacy-owner';
const SEED_SOURCES = new Set(['awl', 'cs-term', 'ielts']);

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
  });
  console.log('apply: done');
}

if (mode === '--verify') {
  const [cards, global, owned, progress, sessions, attempts, lectures, settings] = await Promise.all([
    prisma.card.count(),
    prisma.card.count({ where: { ownerId: null } }),
    prisma.card.count({ where: { ownerId: LEGACY_ID } }),
    prisma.userCard.count({ where: { userId: LEGACY_ID } }),
    prisma.session.count({ where: { userId: LEGACY_ID } }),
    prisma.attempt.count(),
    prisma.lecture.count({ where: { userId: LEGACY_ID } }),
    prisma.userSetting.count({ where: { userId: LEGACY_ID } }),
  ]);
  console.log(
    `verify: cards=${cards} global=${global} owned=${owned} progress=${progress} sessions=${sessions} attempts=${attempts} lectures=${lectures} settings=${settings}`,
  );
}

await prisma.$disconnect();

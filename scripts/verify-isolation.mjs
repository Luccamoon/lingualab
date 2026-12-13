// scripts/verify-isolation.mjs
// Usage: DATABASE_URL='file:./verify.db' node scripts/verify-isolation.mjs [baseUrl]
// Registers two throwaway accounts on a COPY of the database and asserts that
// neither can see or touch the other's data. Exits non-zero on any failure.
import { PrismaClient } from '@prisma/client';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = (process.argv[2] ?? 'http://localhost:3001').replace(/\/$/, '');
const prisma = new PrismaClient();
// Resolved from this file rather than process.cwd(): the server reads process.cwd()/data/uploads,
// and the script may be launched from a different working directory.
const UPLOAD_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'uploads');

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function register(tag) {
  const username = `vfy_${tag}_${Date.now().toString(36)}`;
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'verify-password-1' }),
  });
  if (!res.ok) throw new Error(`register ${username} failed: ${res.status} ${await res.text()}`);
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  const user = await res.json();
  return { username, cookie, id: user.id };
}

function call(acc, pathname, init = {}) {
  const headers = { ...(init.headers ?? {}), ...(acc ? { Cookie: acc.cookie } : {}) };
  return fetch(`${base}${pathname}`, { ...init, headers });
}

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// alice is registered first, so on a freshly migrated copy she inherits the legacy rows.
const alice = await register('a');
const bob = await register('b');

const stamp = Date.now().toString(36);
const cardId = `card-vfy-${stamp}`;
const sessionId = `ses-vfy-${stamp}`;
const lectureId = `lec-vfy-${stamp}`;
const audioName = `verify-${stamp}.mp3`;
const settingKey = `verify-key-${stamp}`;
const surface = `verifyword${stamp}`;

const shared = await prisma.card.findFirst({ where: { ownerId: null }, select: { id: true } });
if (!shared) {
  throw new Error('No shared deck card found: run this against a seeded copy of the database.');
}

// ---- fixtures, all owned by alice ----
await prisma.card.create({
  data: { id: cardId, surface, translation: '校验', source: 'manual', ownerId: alice.id },
});
await prisma.userCard.create({
  data: {
    userId: alice.id,
    cardId,
    due: new Date(),
    interval: 3,
    ease: 2.5,
    reps: 2,
    lapses: 1,
    lastReview: new Date(),
    firstReview: new Date(),
  },
});
// Upsert, not create: on a migrated copy the claim already handed alice a progress row
// for every card, including this shared one (scripts/migrate-multiuser.mjs --apply).
await prisma.userCard.upsert({
  where: { userId_cardId: { userId: alice.id, cardId: shared.id } },
  update: {
    due: new Date(),
    interval: 7,
    ease: 2.5,
    reps: 7,
    lapses: 0,
    lastReview: new Date(),
    firstReview: new Date(),
  },
  create: {
    userId: alice.id,
    cardId: shared.id,
    due: new Date(),
    interval: 7,
    ease: 2.5,
    reps: 7,
    lapses: 0,
    lastReview: new Date(),
    firstReview: new Date(),
  },
});
await prisma.session.create({
  data: { id: sessionId, userId: alice.id, type: 'drill', startedAt: new Date(), seen: 0, correct: 0 },
});
await prisma.attempt.create({
  data: {
    id: `att-vfy-${stamp}`,
    sessionId,
    cardId,
    surface,
    typed: 'x',
    correct: false,
    revealed: false,
    skipped: false,
    charAccuracy: 0,
    targetLen: surface.length,
    elapsedMs: 100,
    at: new Date(),
  },
});
await prisma.lecture.create({
  data: {
    id: lectureId,
    userId: alice.id,
    title: `verify lecture ${stamp}`,
    audioUrl: `/api/audio/${audioName}`,
    createdAt: new Date(),
    segments: {
      create: [{ id: `seg-vfy-${stamp}`, order: 0, start: 0, end: 1, text: 'verify segment' }],
    },
  },
});
await prisma.userSetting.create({
  data: { id: `set-vfy-${stamp}`, userId: alice.id, key: settingKey, value: '"alice-only"' },
});
await mkdir(UPLOAD_DIR, { recursive: true });
await writeFile(path.join(UPLOAD_DIR, audioName), Buffer.from('verify'));

// ---- anonymous ----
const anon = await call(null, '/api/cards');
check('anonymous GET /api/cards is rejected', anon.status === 401, `status ${anon.status}`);

// ---- cards ----
const aliceCards = await readJson(await call(alice, '/api/cards'));
const bobCards = await readJson(await call(bob, '/api/cards'));
check('alice sees her own card', Array.isArray(aliceCards) && aliceCards.some((c) => c.id === cardId));
check("bob cannot see alice's card", Array.isArray(bobCards) && !bobCards.some((c) => c.id === cardId));
check('bob still sees the shared decks', Array.isArray(bobCards) && bobCards.length > 0, `${bobCards?.length} cards`);
const aliceShared = aliceCards?.find((c) => c.id === shared.id);
const bobShared = bobCards?.find((c) => c.id === shared.id);
check('alice sees her own progress on a shared card', aliceShared?.srs?.reps === 7, `reps ${aliceShared?.srs?.reps}`);
check('bob sees the shared card as new', bobShared?.srs?.reps === 0, `reps ${bobShared?.srs?.reps}`);

const bobDelete = await call(bob, `/api/cards?id=${cardId}`, { method: 'DELETE' });
check("bob cannot delete alice's card", bobDelete.status === 403, `status ${bobDelete.status}`);
const bobGrade = await call(bob, '/api/cards/grade', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ cardId, rating: 'good' }),
});
check("bob cannot grade alice's card", bobGrade.status === 404, `status ${bobGrade.status}`);

// ---- sessions and attempts ----
const bobSessions = await readJson(await call(bob, '/api/sessions'));
check("bob cannot see alice's session", Array.isArray(bobSessions) && !bobSessions.some((s) => s.id === sessionId));
const bobAttempts = await call(bob, `/api/attempts?sessionId=${sessionId}`);
check("bob cannot read alice's attempts", bobAttempts.status === 404, `status ${bobAttempts.status}`);
const bobEnd = await call(bob, '/api/sessions/end', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ sessionId }),
});
check("bob cannot end alice's session", bobEnd.status === 404, `status ${bobEnd.status}`);
const aliceAttempts = await readJson(await call(alice, `/api/attempts?sessionId=${sessionId}`));
check('alice reads her own attempts', Array.isArray(aliceAttempts) && aliceAttempts.length === 1);

// ---- settings ----
const aliceSettings = await readJson(await call(alice, '/api/settings'));
const bobSettings = await readJson(await call(bob, '/api/settings'));
check('alice sees her own setting', Array.isArray(aliceSettings) && aliceSettings.some((s) => s.key === settingKey));
check("bob cannot see alice's setting", Array.isArray(bobSettings) && !bobSettings.some((s) => s.key === settingKey));

// ---- lectures and audio ----
const bobLectures = await readJson(await call(bob, '/api/lectures'));
check("bob cannot see alice's lecture", Array.isArray(bobLectures) && !bobLectures.some((l) => l.id === lectureId));
const bobLecture = await call(bob, `/api/lectures?id=${lectureId}`);
check("bob cannot open alice's lecture", bobLecture.status === 404, `status ${bobLecture.status}`);
const aliceAudio = await call(alice, `/api/audio/${audioName}`);
const bobAudio = await call(bob, `/api/audio/${audioName}`);
check('alice can stream her own audio', aliceAudio.status === 200, `status ${aliceAudio.status}`);
check("bob cannot stream alice's audio", bobAudio.status === 404, `status ${bobAudio.status}`);

// ---- backup ----
const bobBackup = await (await call(bob, '/api/backup')).text();
check(
  "bob's backup excludes alice's data",
  !bobBackup.includes(cardId) && !bobBackup.includes(sessionId) && !bobBackup.includes(lectureId),
);
const aliceBackup = await (await call(alice, '/api/backup')).text();
check(
  "alice's backup includes her own data",
  aliceBackup.includes(cardId) && aliceBackup.includes(sessionId) && aliceBackup.includes(lectureId),
);

// ---- backup import: a crafted body must not copy, move or delete another user's rows ----
async function ownedCounts(userId) {
  const [cards, progress, sessions, lectures, settings] = await Promise.all([
    prisma.card.count({ where: { ownerId: userId } }),
    prisma.userCard.count({ where: { userId } }),
    prisma.session.count({ where: { userId } }),
    prisma.lecture.count({ where: { userId } }),
    prisma.userSetting.count({ where: { userId } }),
  ]);
  return { cards, progress, sessions, lectures, settings };
}

// bob owns rows of his own first, so a refused import is observably rolled back instead
// of trivially "unchanged".
const bobSessionId = `ses-bob-${stamp}`;
const bobSettingKey = `bob-key-${stamp}`;
await prisma.session.create({
  data: { id: bobSessionId, userId: bob.id, type: 'drill', startedAt: new Date(), seen: 0, correct: 0 },
});
await prisma.userSetting.create({
  data: { id: `set-bob-${stamp}`, userId: bob.id, key: bobSettingKey, value: '"bob-only"' },
});

const aliceBefore = await ownedCounts(alice.id);
const bobBefore = await ownedCounts(bob.id);
const aliceAttemptsBefore = await prisma.attempt.count({ where: { sessionId } });

// A v2 body that claims alice's card, session and lecture ids and her setting key.
// Those ids are primary keys alice already owns, so the import cannot succeed: the first
// batch hits the unique constraint and the whole transaction rolls back. A 200 here would
// mean bob's import had overwritten rows whose ids belong to her.
const crafted = {
  app: 'lingualab',
  version: 2,
  exportedAt: new Date().toISOString(),
  cards: [
    {
      id: cardId,
      surface: `${surface}crafted`,
      source: 'manual',
      srs: { due: new Date().toISOString(), interval: 1, ease: 2.5, reps: 1, lapses: 0 },
    },
  ],
  progress: [{ cardId, srs: { due: new Date().toISOString(), interval: 1, ease: 2.5, reps: 1, lapses: 0 } }],
  sessions: [
    { id: sessionId, type: 'drill', startedAt: new Date().toISOString(), metrics: { seen: 0, correct: 0 } },
  ],
  attempts: [
    {
      id: `att-craft-${stamp}`,
      sessionId,
      cardId,
      surface: `${surface}crafted`,
      typed: 'x',
      correct: false,
      revealed: false,
      skipped: false,
      charAccuracy: 0,
      targetLen: 1,
      elapsedMs: 10,
      at: new Date().toISOString(),
    },
  ],
  lectures: [
    { id: lectureId, title: 'crafted', transcript: [{ start: 0, end: 1, text: 'crafted segment' }] },
  ],
  settings: [{ key: settingKey, value: 'crafted' }],
};
const craftedRes = await call(bob, '/api/backup', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(crafted),
});
check("bob's import that reuses alice's ids is refused", craftedRes.status >= 400, `status ${craftedRes.status}`);

const aliceAfter = await ownedCounts(alice.id);
check(
  "bob's refused import leaves alice's rows untouched",
  JSON.stringify(aliceAfter) === JSON.stringify(aliceBefore),
  JSON.stringify(aliceAfter),
);
const bobAfter = await ownedCounts(bob.id);
check(
  "bob's refused import restores bob's own rows",
  JSON.stringify(bobAfter) === JSON.stringify(bobBefore),
  JSON.stringify(bobAfter),
);

const recycledCard = await prisma.card.findUnique({ where: { id: cardId }, select: { ownerId: true, surface: true } });
check(
  'the recycled card id still belongs to alice',
  recycledCard?.ownerId === alice.id && recycledCard?.surface === surface,
);
const recycledSession = await prisma.session.findUnique({ where: { id: sessionId }, select: { userId: true } });
const recycledLecture = await prisma.lecture.findUnique({ where: { id: lectureId }, select: { userId: true } });
check(
  'the recycled session and lecture ids still belong to alice',
  recycledSession?.userId === alice.id && recycledLecture?.userId === alice.id,
);
check("no attempt was appended to alice's session", (await prisma.attempt.count({ where: { sessionId } })) === aliceAttemptsBefore);
const hijackedSetting = await prisma.userSetting.findFirst({ where: { userId: bob.id, key: settingKey } });
check("bob did not gain alice's setting key", hijackedSetting === null);

// A well-formed import of bob's own rows must still work: this is the batched write path
// (createMany per table) against the real SQLite copy, not a mock.
const bobCardId = `card-bob-${stamp}`;
const bobNewSessionId = `ses-bobnew-${stamp}`;
const bobLectureId = `lec-bob-${stamp}`;
const ownImport = {
  app: 'lingualab',
  version: 2,
  exportedAt: new Date().toISOString(),
  cards: [
    {
      id: bobCardId,
      surface: `bobword${stamp}`,
      translation: '鲍勃',
      source: 'manual',
      srs: { due: new Date().toISOString(), interval: 1, ease: 2.5, reps: 0, lapses: 0 },
    },
  ],
  progress: [],
  sessions: [
    { id: bobNewSessionId, type: 'drill', startedAt: new Date().toISOString(), metrics: { seen: 3, correct: 2 } },
  ],
  attempts: [
    {
      id: `att-bob-${stamp}`,
      sessionId: bobNewSessionId,
      cardId: bobCardId,
      surface: `bobword${stamp}`,
      typed: 'x',
      correct: true,
      revealed: false,
      skipped: false,
      charAccuracy: 1,
      targetLen: 1,
      elapsedMs: 20,
      at: new Date().toISOString(),
    },
  ],
  lectures: [
    { id: bobLectureId, title: `bob lecture ${stamp}`, transcript: [{ start: 0, end: 1, text: 'bob segment' }] },
  ],
  settings: [{ key: bobSettingKey, value: 'imported' }],
};
const ownRes = await call(bob, '/api/backup', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(ownImport),
});
check("bob's own import is accepted", ownRes.status === 200, `status ${ownRes.status}`);
const importedCard = await prisma.card.findUnique({ where: { id: bobCardId }, select: { ownerId: true } });
const importedLecture = await prisma.lecture.findUnique({
  where: { id: bobLectureId },
  include: { segments: true },
});
check(
  'the imported rows land under bob',
  importedCard?.ownerId === bob.id && importedLecture?.segments.length === 1,
);
check("a successful import still leaves alice's rows untouched", JSON.stringify(await ownedCounts(alice.id)) === JSON.stringify(aliceBefore));

// ---- review counters ----
const since = encodeURIComponent(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
const bobReview = await readJson(await call(bob, `/api/review/today?since=${since}`));
check("bob's review counters ignore alice's progress", bobReview?.newToday === 0, `newToday ${bobReview?.newToday}`);

// ---- daily quota: exhausted counters must be refused before the provider is called ----
const day = new Date().toISOString().slice(0, 10);
await prisma.aiUsage.upsert({
  where: { userId_day_kind: { userId: bob.id, day, kind: 'ai' } },
  update: { count: 20 },
  create: { userId: bob.id, day, kind: 'ai', count: 20 },
});
const bobAi = await call(bob, '/api/ai', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'reading-annotate', text: 'hello' }),
});
check('AI quota returns 429 at the limit', bobAi.status === 429, `status ${bobAi.status}`);

await prisma.aiUsage.upsert({
  where: { userId_day_kind: { userId: bob.id, day, kind: 'transcribe' } },
  update: { count: 5 },
  create: { userId: bob.id, day, kind: 'transcribe', count: 5 },
});
const bobTranscribe = await call(bob, '/api/transcribe', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: 'https://example.com/watch?v=verify' }),
});
check('transcription quota returns 429 at the limit', bobTranscribe.status === 429, `status ${bobTranscribe.status}`);

// ---- cleanup: the audio fixture is the only file this script creates ----
await unlink(path.join(UPLOAD_DIR, audioName)).catch(() => {});
await prisma.$disconnect();
console.log(failures === 0 ? '\nAll isolation checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);

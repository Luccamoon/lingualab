// Create the LinguaLab schema on a libSQL/Turso database.
// `prisma db push` only speaks to the built-in SQLite engine, so for remote
// libsql:// URLs we apply the equivalent DDL directly via @libsql/client.
//
// Usage:
//   DATABASE_URL=libsql://your-db.turso.io DATABASE_AUTH_TOKEN=... node scripts/push-libsql.mjs
import { createClient } from '@libsql/client';

const url = process.env.DATABASE_URL;
// libsql:// for Turso; file: allowed for local adapter testing.
if (!url || !(url.startsWith('libsql://') || url.startsWith('file:'))) {
  console.error('Set DATABASE_URL to a libsql:// URL (and DATABASE_AUTH_TOKEN), or file: for local testing.');
  process.exit(1);
}

const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });

const statements = [
  `CREATE TABLE IF NOT EXISTS "Card" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "surface" TEXT NOT NULL,
    "translation" TEXT,
    "phonetic" TEXT,
    "audioUrl" TEXT,
    "context" TEXT,
    "source" TEXT NOT NULL,
    "due" DATETIME NOT NULL,
    "interval" INTEGER NOT NULL,
    "ease" REAL NOT NULL,
    "reps" INTEGER NOT NULL,
    "lapses" INTEGER NOT NULL,
    "lastReview" DATETIME,
    "firstReview" DATETIME
  )`,
  `CREATE INDEX IF NOT EXISTS "Card_source_idx" ON "Card"("source")`,
  `CREATE INDEX IF NOT EXISTS "Card_due_idx" ON "Card"("due")`,
  `CREATE TABLE IF NOT EXISTS "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL,
    "endedAt" DATETIME,
    "wpm" INTEGER,
    "accuracy" INTEGER,
    "seen" INTEGER NOT NULL,
    "correct" INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "Session_startedAt_idx" ON "Session"("startedAt")`,
  `CREATE INDEX IF NOT EXISTS "Session_type_idx" ON "Session"("type")`,
  `CREATE TABLE IF NOT EXISTS "Attempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "typed" TEXT NOT NULL,
    "correct" BOOLEAN NOT NULL,
    "revealed" BOOLEAN NOT NULL,
    "skipped" BOOLEAN NOT NULL,
    "charAccuracy" REAL NOT NULL,
    "targetLen" INTEGER NOT NULL,
    "elapsedMs" INTEGER NOT NULL,
    "at" DATETIME NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "Attempt_sessionId_idx" ON "Attempt"("sessionId")`,
  `CREATE TABLE IF NOT EXISTS "Lecture" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "audioUrl" TEXT,
    "createdAt" DATETIME NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "Segment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lectureId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "start" REAL NOT NULL,
    "end" REAL NOT NULL,
    "text" TEXT NOT NULL,
    CONSTRAINT "Segment_lectureId_fkey" FOREIGN KEY ("lectureId") REFERENCES "Lecture" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "Segment_lectureId_idx" ON "Segment"("lectureId")`,
  `CREATE TABLE IF NOT EXISTS "Setting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
  )`,
];

for (const sql of statements) {
  await client.execute(sql);
}

// Databases created before the daily new-card budget predate Card.firstReview.
const columns = await client.execute(`PRAGMA table_info("Card")`);
if (!columns.rows.some((row) => row.name === 'firstReview')) {
  await client.execute(`ALTER TABLE "Card" ADD COLUMN "firstReview" DATETIME`);
  console.log('Added Card.firstReview');
}
console.log(`Schema applied to ${url.replace(/\/\/([^/@]+)@/, '//***@')}`);
client.close();
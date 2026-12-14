import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateBackup, type Backup } from '../src/db/backup';

// Import-route fakes. The handler takes a v2 backup and writes it inside one
// transaction, so nothing here needs a database: the transaction callback is run
// against a fake client that records what was written.

const authOr401 = vi.fn();
const transaction = vi.fn();

const cardCreateMany = vi.fn();
const cardFindMany = vi.fn();
const cardDeleteMany = vi.fn();
const userCardCreateMany = vi.fn();
const userCardDeleteMany = vi.fn();
const sessionFindMany = vi.fn();
const sessionCreateMany = vi.fn();
const sessionDeleteMany = vi.fn();
const attemptCreateMany = vi.fn();
const attemptDeleteMany = vi.fn();
const lectureCreate = vi.fn();
const lectureDeleteMany = vi.fn();
const segmentCreateMany = vi.fn();
const userSettingCreateMany = vi.fn();
const userSettingDeleteMany = vi.fn();

const tx = {
  card: {
    createMany: (...args: unknown[]) => cardCreateMany(...args),
    findMany: (...args: unknown[]) => cardFindMany(...args),
    deleteMany: (...args: unknown[]) => cardDeleteMany(...args),
  },
  userCard: {
    createMany: (...args: unknown[]) => userCardCreateMany(...args),
    deleteMany: (...args: unknown[]) => userCardDeleteMany(...args),
  },
  session: {
    findMany: (...args: unknown[]) => sessionFindMany(...args),
    createMany: (...args: unknown[]) => sessionCreateMany(...args),
    deleteMany: (...args: unknown[]) => sessionDeleteMany(...args),
  },
  attempt: {
    createMany: (...args: unknown[]) => attemptCreateMany(...args),
    deleteMany: (...args: unknown[]) => attemptDeleteMany(...args),
  },
  lecture: {
    create: (...args: unknown[]) => lectureCreate(...args),
    deleteMany: (...args: unknown[]) => lectureDeleteMany(...args),
  },
  segment: {
    createMany: (...args: unknown[]) => segmentCreateMany(...args),
  },
  userSetting: {
    createMany: (...args: unknown[]) => userSettingCreateMany(...args),
    deleteMany: (...args: unknown[]) => userSettingDeleteMany(...args),
  },
};

vi.mock('@/lib/server/prisma', () => ({
  prisma: { $transaction: (...args: unknown[]) => transaction(...args) },
}));

vi.mock('@/lib/server/http', () => ({
  authOr401: (...args: unknown[]) => authOr401(...args),
}));

import * as backupRoute from '@/app/api/backup/route';

function validBackup(): Backup {
  return {
    app: 'lingualab',
    version: 2,
    exportedAt: '2026-12-10T12:00:00.000Z',
    cards: [
      {
        id: 'card-1',
        surface: 'cache',
        source: 'cs-term',
        srs: { due: '2026-12-11T12:00:00.000Z', interval: 1, ease: 2.5, reps: 1, lapses: 0 },
      },
    ],
    progress: [
      {
        cardId: 'card-1',
        srs: { due: '2026-12-11T12:00:00.000Z', interval: 1, ease: 2.5, reps: 1, lapses: 0 },
      },
    ],
    sessions: [],
    attempts: [],
    lectures: [],
    settings: [{ key: 'seeded-v1', value: true }],
  };
}

describe('validateBackup', () => {
  it('accepts a well-formed backup', () => {
    expect(validateBackup(validBackup()).cards).toHaveLength(1);
  });

  it('rejects non-objects and foreign files', () => {
    expect(() => validateBackup(null)).toThrow();
    expect(() => validateBackup({ app: 'other', version: 2 })).toThrow(/LinguaLab/);
  });

  it('rejects unsupported versions', () => {
    expect(() => validateBackup({ ...validBackup(), version: 1 })).toThrow(/version/);
  });

  it('rejects missing tables', () => {
    const b = validBackup() as Partial<Backup>;
    delete b.attempts;
    expect(() => validateBackup(b)).toThrow(/attempts/);
  });

  it('rejects cards with invalid srs fields', () => {
    const b = validBackup();
    b.cards[0].srs.ease = 'high' as unknown as number;
    expect(() => validateBackup(b)).toThrow(/invalid card/);
  });

  it('rejects progress entries with invalid srs fields', () => {
    const b = validBackup();
    b.progress[0].srs.ease = 'high' as unknown as number;
    expect(() => validateBackup(b)).toThrow(/invalid progress/);
  });

  it('rejects malformed sessions, attempts, lectures and settings', () => {
    const withTable = (table: string, rows: unknown[]) =>
      validateBackup({ ...validBackup(), [table]: rows } as unknown);
    expect(() => withTable('sessions', [{ id: 's-1' }])).toThrow(/invalid session/);
    expect(() => withTable('attempts', [{ id: 'a-1' }])).toThrow(/invalid attempt/);
    expect(() => withTable('lectures', [{ id: 'l-1', title: 'L' }])).toThrow(/invalid lecture/);
    expect(() => withTable('settings', [{}])).toThrow(/invalid setting/);
  });
});

/** The import body is JSON, so these are plain objects rather than typed rows. */
function importBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    app: 'lingualab',
    version: 2,
    exportedAt: '2026-12-11T12:00:00.000Z',
    cards: [],
    progress: [],
    sessions: [],
    attempts: [],
    lectures: [],
    settings: [],
    ...overrides,
  };
}

function cardRow(id: string, surface: string): Record<string, unknown> {
  return {
    id,
    surface,
    source: 'manual',
    srs: { due: '2026-12-11T12:00:00.000Z', interval: 1, ease: 2.5, reps: 1, lapses: 0 },
  };
}

function sessionRow(id: string): Record<string, unknown> {
  return { id, type: 'drill', startedAt: '2026-12-11T12:00:00.000Z', metrics: { seen: 10, correct: 8 } };
}

function attemptRow(id: string, sessionId: string): Record<string, unknown> {
  return {
    id,
    sessionId,
    cardId: 'card-1',
    surface: 'cache',
    typed: 'cache',
    correct: true,
    revealed: false,
    skipped: false,
    charAccuracy: 1,
    targetLen: 5,
    elapsedMs: 900,
    at: '2026-12-11T12:00:00.000Z',
  };
}

function rawRequest(body: string): NextRequest {
  return new NextRequest(new URL('/api/backup', 'http://localhost'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

function declaredRequest(body: unknown, contentLength: number): NextRequest {
  return new NextRequest(new URL('/api/backup', 'http://localhost'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': String(contentLength) },
    body: JSON.stringify(body),
  });
}

function importRequest(body: unknown): NextRequest {
  return new NextRequest(new URL('/api/backup', 'http://localhost'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  for (const mock of [
    authOr401,
    transaction,
    cardCreateMany,
    cardFindMany,
    cardDeleteMany,
    userCardCreateMany,
    userCardDeleteMany,
    sessionFindMany,
    sessionCreateMany,
    sessionDeleteMany,
    attemptCreateMany,
    attemptDeleteMany,
    lectureCreate,
    lectureDeleteMany,
    segmentCreateMany,
    userSettingCreateMany,
    userSettingDeleteMany,
  ]) {
    mock.mockReset();
  }
  authOr401.mockResolvedValue({ id: 'u1', username: 'alice' });
  sessionFindMany.mockResolvedValue([]);
  cardFindMany.mockResolvedValue([]);
  transaction.mockImplementation(async (fn: (client: unknown) => Promise<void>) => fn(tx));
});

// Task 13 / I5: the import used to run five single-row loops inside a default 5s
// transaction, so a large but well-formed backup failed as an opaque 500, and any size
// of body was accepted. These cases pin the cap and the batching.
describe('POST /api/backup import limits', () => {
  it('refuses an oversized body without opening a transaction', async () => {
    const cards = Array.from({ length: 5001 }, (_, i) => cardRow(`card-${i}`, `word-${i}`));
    const res = await backupRoute.POST(importRequest(importBody({ cards })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Backup is too large to import.' });
    expect(transaction).not.toHaveBeenCalled();
    expect(cardCreateMany).not.toHaveBeenCalled();
  });

  it('applies the cap per table, and only above it', async () => {
    const settings = Array.from({ length: 500 }, (_, i) => ({ key: `k${i}`, value: i }));
    const atCap = await backupRoute.POST(importRequest(importBody({ settings })));
    expect(atCap.status).toBe(200);

    const lectures = Array.from({ length: 501 }, (_, i) => ({ id: `lec-${i}`, title: `L${i}`, transcript: [] }));
    const overCap = await backupRoute.POST(importRequest(importBody({ lectures })));
    expect(overCap.status).toBe(400);
  });

  it('writes a multi-row import in batches and drops foreign attempts', async () => {
    cardFindMany.mockResolvedValue([{ id: 'card-1' }]);
    const res = await backupRoute.POST(
      importRequest(
        importBody({
          cards: [cardRow('card-1', 'cache'), cardRow('card-2', 'heap')],
          progress: [{ cardId: 'card-1', srs: { due: '2026-12-11T12:00:00.000Z', interval: 1, ease: 2.5, reps: 1, lapses: 0 } }],
          sessions: [sessionRow('s-1')],
          attempts: [attemptRow('a-1', 's-1'), attemptRow('a-foreign', 's-elsewhere')],
          lectures: [{ id: 'lec-1', title: 'Lecture', transcript: [{ start: 0, end: 1, text: 'hi' }, { start: 1, end: 2, text: 'there' }] }],
          settings: [{ key: 'seeded-v1', value: true }, { key: 'theme', value: 'dark' }],
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 60_000, maxWait: 30_000 });

    const cards = cardCreateMany.mock.calls[0][0].data as { id: string; ownerId: string }[];
    expect(cards.map((c) => c.id)).toEqual(['card-1', 'card-2']);
    expect(cards.every((c) => c.ownerId === 'u1')).toBe(true);

    const progress = userCardCreateMany.mock.calls[0][0].data as { userId: string; cardId: string }[];
    expect(progress).toHaveLength(1);
    expect(progress[0]).toMatchObject({ userId: 'u1', cardId: 'card-1' });

    expect(sessionCreateMany.mock.calls[0][0].data).toHaveLength(1);
    // Only the attempt whose session this import created survives the filter.
    const attempts = attemptCreateMany.mock.calls[0][0].data as { id: string }[];
    expect(attempts.map((a) => a.id)).toEqual(['a-1']);

    expect(lectureCreate).toHaveBeenCalledTimes(1);
    const segments = segmentCreateMany.mock.calls[0][0].data as { lectureId: string; order: number }[];
    expect(segments).toHaveLength(2);
    expect(segments.map((s) => s.order)).toEqual([0, 1]);
    expect(segments.every((s) => s.lectureId === 'lec-1')).toBe(true);

    const settings = userSettingCreateMany.mock.calls[0][0].data as { id: string }[];
    expect(settings).toHaveLength(2);
    expect(settings.every((s) => s.id.startsWith('set-'))).toBe(true);

    // The wipe is still scoped to the caller.
    expect(cardDeleteMany).toHaveBeenCalledWith({ where: { ownerId: 'u1' } });
    expect(sessionDeleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });
});

// P0: the body used to be buffered whole with no byte cap, and validateBackup was
// never called, so a hand-edited file failed inside the transaction with a 500.
describe('POST /api/backup body validation', () => {
  it('refuses a body that is not JSON', async () => {
    const res = await backupRoute.POST(rawRequest('{ not json'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Backup is not valid JSON.' });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('refuses a declared body over the byte cap without opening a transaction', async () => {
    const res = await backupRoute.POST(declaredRequest(importBody(), 17 * 1024 * 1024));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'Backup is too large to import.' });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('refuses a malformed table with 400 instead of failing mid-transaction', async () => {
    const res = await backupRoute.POST(importRequest(importBody({ attempts: [{ id: 'a-1' }] })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Backup contains an invalid attempt entry.' });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('drops the audio link, which the backup can neither restore nor be trusted with', async () => {
    const res = await backupRoute.POST(
      importRequest(
        importBody({
          lectures: [
            {
              id: 'lec-1',
              title: 'Lecture',
              audioUrl: '/api/audio/someone-elses.mp3',
              transcript: [{ start: 0, end: 1, text: 'hi' }],
            },
          ],
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(lectureCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ id: 'lec-1', userId: 'u1', audioUrl: null }),
      }),
    );
  });

  it('refuses a foreign file before touching the database', async () => {
    const res = await backupRoute.POST(importRequest({ app: 'other', version: 2 }));
    expect(res.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });
});

import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Route-level authorization tests. Nothing here touches a database: the Prisma
// client and the auth guard are mocked, so the handlers run against fakes that
// answer according to the `where` clause they are given. Dropping an ownership
// filter therefore changes what the fakes return, and the assertions below fail.

const sessionFindMany = vi.fn();
const sessionFindFirst = vi.fn();
const sessionCreate = vi.fn();
const sessionUpdate = vi.fn();
const attemptFindMany = vi.fn();
const attemptCreate = vi.fn();
const userCardFindMany = vi.fn();
const userCardCount = vi.fn();

vi.mock('@/lib/server/prisma', () => ({
  prisma: {
    session: {
      findMany: (...args: unknown[]) => sessionFindMany(...args),
      findFirst: (...args: unknown[]) => sessionFindFirst(...args),
      create: (...args: unknown[]) => sessionCreate(...args),
      update: (...args: unknown[]) => sessionUpdate(...args),
    },
    attempt: {
      findMany: (...args: unknown[]) => attemptFindMany(...args),
      create: (...args: unknown[]) => attemptCreate(...args),
    },
    userCard: {
      findMany: (...args: unknown[]) => userCardFindMany(...args),
      count: (...args: unknown[]) => userCardCount(...args),
    },
  },
}));

const authOr401 = vi.fn();
vi.mock('@/lib/server/http', () => ({
  authOr401: (...args: unknown[]) => authOr401(...args),
}));

import * as sessionsRoute from '@/app/api/sessions/route';
import * as sessionsEndRoute from '@/app/api/sessions/end/route';
import * as attemptsRoute from '@/app/api/attempts/route';
import * as reviewTodayRoute from '@/app/api/review/today/route';

const prismaMocks = [
  sessionFindMany,
  sessionFindFirst,
  sessionCreate,
  sessionUpdate,
  attemptFindMany,
  attemptCreate,
  userCardFindMany,
  userCardCount,
];

interface WhereClause {
  id?: string;
  userId?: string;
  type?: string;
  sessionId?: string | { in: string[] };
  cardId?: { in: string[] };
  at?: { gte: Date };
  firstReview?: { gte: Date };
}

interface QueryArgs {
  where?: WhereClause;
  select?: Record<string, boolean>;
  data?: Record<string, unknown>;
}

// u1 owns s-own; u2 owns s-other. a-orphan has an empty sessionId, which is
// exactly the row an unscoped `sessionId: ''` query would leak.
const SESSIONS = [
  { id: 's-own', userId: 'u1', type: 'review', startedAt: new Date('2026-01-01T00:00:00.000Z'), endedAt: null, wpm: null, accuracy: null, seen: 0, correct: 0 },
  { id: 's-other', userId: 'u2', type: 'review', startedAt: new Date('2026-01-02T00:00:00.000Z'), endedAt: null, wpm: null, accuracy: null, seen: 0, correct: 0 },
];

const ATTEMPTS = [
  { id: 'a-own', sessionId: 's-own', cardId: 'c1', surface: 'cache', typed: 'cache', correct: true, revealed: false, skipped: false, charAccuracy: 1, targetLen: 5, elapsedMs: 900, at: new Date('2026-01-01T10:00:00.000Z') },
  { id: 'a-other', sessionId: 's-other', cardId: 'c2', surface: 'heap', typed: 'heap', correct: false, revealed: false, skipped: false, charAccuracy: 0.5, targetLen: 4, elapsedMs: 800, at: new Date('2026-01-02T10:00:00.000Z') },
  { id: 'a-orphan', sessionId: '', cardId: 'c3', surface: 'stack', typed: 'stack', correct: true, revealed: false, skipped: false, charAccuracy: 1, targetLen: 5, elapsedMs: 700, at: new Date('2026-01-02T11:00:00.000Z') },
];

const USER_CARDS = [
  { userId: 'u1', cardId: 'c1', firstReview: new Date('2025-12-01T00:00:00.000Z') },
  { userId: 'u1', cardId: 'c2', firstReview: new Date('2026-01-02T00:00:00.000Z') },
  { userId: 'u2', cardId: 'c1', firstReview: new Date('2026-01-02T00:00:00.000Z') },
  { userId: 'u2', cardId: 'c3', firstReview: new Date('2026-01-02T00:00:00.000Z') },
];

const newSession = {
  id: 's-new',
  type: 'typing',
  startedAt: '2026-01-03T00:00:00.000Z',
  metrics: { seen: 0, correct: 0 },
};

const newAttempt = {
  id: 'a-new',
  sessionId: 's-own',
  cardId: 'c1',
  surface: 'cache',
  typed: 'cache',
  correct: true,
  revealed: false,
  skipped: false,
  charAccuracy: 1,
  targetLen: 5,
  elapsedMs: 900,
  at: '2026-01-03T10:00:00.000Z',
};

function matchesSession(row: { id: string; userId: string; type: string }, where: WhereClause): boolean {
  if (where.id !== undefined && row.id !== where.id) return false;
  if (where.userId !== undefined && row.userId !== where.userId) return false;
  if (where.type !== undefined && row.type !== where.type) return false;
  return true;
}

function project(row: object, select?: Record<string, boolean>): Record<string, unknown> {
  const source = row as unknown as Record<string, unknown>;
  if (!select) return source;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(select)) {
    if (select[key]) out[key] = source[key];
  }
  return out;
}

function installPrismaFakes(): void {
  sessionFindMany.mockImplementation(async (args: QueryArgs = {}) => {
    const where = args.where ?? {};
    return SESSIONS.filter((row) => matchesSession(row, where)).map((row) => project(row, args.select));
  });
  sessionFindFirst.mockImplementation(async (args: QueryArgs = {}) => {
    const where = args.where ?? {};
    const row = SESSIONS.find((candidate) => matchesSession(candidate, where));
    return row ? project(row, args.select) : null;
  });
  sessionCreate.mockImplementation(async (args: QueryArgs = {}) => {
    const data = args.data ?? {};
    return {
      id: data.id,
      type: data.type,
      startedAt: data.startedAt,
      endedAt: data.endedAt ?? null,
      wpm: data.wpm ?? null,
      accuracy: data.accuracy ?? null,
      seen: data.seen ?? 0,
      correct: data.correct ?? 0,
    };
  });
  sessionUpdate.mockImplementation(async (args: QueryArgs = {}) => {
    const base = SESSIONS.find((row) => row.id === args.where?.id) ?? SESSIONS[0];
    return { ...base, ...(args.data ?? {}) };
  });
  attemptFindMany.mockImplementation(async (args: QueryArgs = {}) => {
    const where = args.where ?? {};
    const sessionId = where.sessionId;
    let rows = ATTEMPTS;
    if (typeof sessionId === 'string') rows = rows.filter((row) => row.sessionId === sessionId);
    else if (sessionId) rows = rows.filter((row) => sessionId.in.includes(row.sessionId));
    const since = where.at?.gte;
    if (since) rows = rows.filter((row) => row.at >= since);
    return rows.map((row) => project(row, args.select));
  });
  attemptCreate.mockImplementation(async (args: QueryArgs = {}) => ({ ...(args.data ?? {}) }));
  userCardFindMany.mockImplementation(async (args: QueryArgs = {}) => {
    const where = args.where ?? {};
    let rows = USER_CARDS;
    if (where.userId !== undefined) rows = rows.filter((row) => row.userId === where.userId);
    const cardIds = where.cardId?.in;
    if (cardIds) rows = rows.filter((row) => cardIds.includes(row.cardId));
    return rows.map((row) => project(row, args.select));
  });
  userCardCount.mockImplementation(async (args: QueryArgs = {}) => {
    const where = args.where ?? {};
    let rows = USER_CARDS;
    if (where.userId !== undefined) rows = rows.filter((row) => row.userId === where.userId);
    const since = where.firstReview?.gte;
    if (since) rows = rows.filter((row) => row.firstReview >= since);
    return rows.length;
  });
}

function makeRequest(url: string, body?: unknown): NextRequest {
  return new NextRequest(new URL(url, 'http://localhost'), {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function signIn(): void {
  authOr401.mockResolvedValue({ id: 'u1', username: 'alice' });
}

function signOut(): void {
  authOr401.mockResolvedValue(NextResponse.json({ error: 'Not signed in.' }, { status: 401 }));
}

beforeEach(() => {
  for (const mock of prismaMocks) mock.mockReset();
  authOr401.mockReset();
  installPrismaFakes();
});

describe('route authorization', () => {
  it('returns 401 from all six entry points and calls no prisma method', async () => {
    signOut();
    const entryPoints: (() => Promise<Response>)[] = [
      () => sessionsRoute.GET(makeRequest('/api/sessions')),
      () => sessionsRoute.POST(makeRequest('/api/sessions', newSession)),
      () => sessionsEndRoute.POST(makeRequest('/api/sessions/end', { sessionId: 's-own' })),
      () => attemptsRoute.GET(makeRequest('/api/attempts')),
      () => attemptsRoute.POST(makeRequest('/api/attempts', newAttempt)),
      () => reviewTodayRoute.GET(makeRequest('/api/review/today')),
    ];
    for (const call of entryPoints) {
      const res = await call();
      expect(res.status).toBe(401);
    }
    expect(authOr401).toHaveBeenCalledTimes(6);
    expect(prismaMocks.flatMap((mock) => mock.mock.calls)).toHaveLength(0);
  });

  it('stamps the caller as the owner of a new session', async () => {
    signIn();
    const res = await sessionsRoute.POST(makeRequest('/api/sessions', newSession));
    expect(res.status).toBe(200);
    expect(sessionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ id: 's-new', userId: 'u1' }),
    });
  });

  it('lists only the caller own sessions', async () => {
    signIn();
    const res = await sessionsRoute.GET(makeRequest('/api/sessions'));
    expect(res.status).toBe(200);
    expect(sessionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 'u1' }) }),
    );
    const body = (await res.json()) as { id: string }[];
    expect(body.map((row) => row.id)).toEqual(['s-own']);
  });

  it('refuses to end another user session and writes nothing', async () => {
    signIn();
    const res = await sessionsEndRoute.POST(makeRequest('/api/sessions/end', { sessionId: 's-other' }));
    expect(res.status).toBe(404);
    expect(attemptFindMany).not.toHaveBeenCalled();
    expect(sessionUpdate).not.toHaveBeenCalled();
  });

  it('returns 404 when reading another user session attempts', async () => {
    signIn();
    const res = await attemptsRoute.GET(makeRequest('/api/attempts?sessionId=s-other'));
    expect(res.status).toBe(404);
    expect(attemptFindMany).not.toHaveBeenCalled();
  });

  it('falls back to own sessions when sessionId is empty', async () => {
    signIn();
    const res = await attemptsRoute.GET(makeRequest('/api/attempts?sessionId='));
    expect(res.status).toBe(200);
    expect(attemptFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sessionId: { in: ['s-own'] } } }),
    );
    const body = (await res.json()) as { id: string }[];
    expect(body.map((row) => row.id)).toEqual(['a-own']);
  });

  it('refuses to append an attempt to another user session', async () => {
    signIn();
    const res = await attemptsRoute.POST(
      makeRequest('/api/attempts', { ...newAttempt, sessionId: 's-other' }),
    );
    expect(res.status).toBe(404);
    expect(attemptCreate).not.toHaveBeenCalled();
  });

  it('counts review activity for the caller only', async () => {
    signIn();
    const res = await reviewTodayRoute.GET(makeRequest('/api/review/today?since=2026-01-01T00:00:00.000Z'));
    expect(res.status).toBe(200);
    expect(sessionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 'u1', type: 'review' }) }),
    );
    expect(userCardFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 'u1' }) }),
    );
    expect(userCardCount).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 'u1' }) }),
    );
    expect(await res.json()).toEqual({ reviewedToday: 1, newToday: 1 });
  });
});

import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
const userFindUnique = vi.fn();
const userCount = vi.fn();

// Lectures and the audio files they reference.
const lectureFindMany = vi.fn();
const lectureFindFirst = vi.fn();
const lectureCreate = vi.fn();
const lectureUpdate = vi.fn();
const lectureDelete = vi.fn();
const cardGroupBy = vi.fn();

// The daily AI allowance counter (AiUsage), shared by /api/ai and /api/transcribe.
const aiUsageFindUnique = vi.fn();
const aiUsageUpsert = vi.fn();

// The upload routes read and write files: mocked so no case touches disk.
const readFile = vi.fn();
const writeFile = vi.fn();
const mkdir = vi.fn();
const unlink = vi.fn();

// The transcription service would call Whisper / yt-dlp: stubbed out.
const transcribeBuffer = vi.fn();
const transcribeYouTube = vi.fn();
const youtubeToolsAvailable = vi.fn();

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
    // Task 11: registration and sign-in look the account up by username.
    user: {
      findUnique: (...args: unknown[]) => userFindUnique(...args),
      count: (...args: unknown[]) => userCount(...args),
    },
    // Task 10: both metered routes charge the daily allowance before the paid call.
    aiUsage: {
      findUnique: (...args: unknown[]) => aiUsageFindUnique(...args),
      upsert: (...args: unknown[]) => aiUsageUpsert(...args),
    },
    lecture: {
      findMany: (...args: unknown[]) => lectureFindMany(...args),
      findFirst: (...args: unknown[]) => lectureFindFirst(...args),
      create: (...args: unknown[]) => lectureCreate(...args),
      update: (...args: unknown[]) => lectureUpdate(...args),
      delete: (...args: unknown[]) => lectureDelete(...args),
    },
    card: {
      groupBy: (...args: unknown[]) => cardGroupBy(...args),
    },
  },
}));

vi.mock('@/lib/server/seed', () => ({ ensureSeeded: async () => {} }));

const authOr401 = vi.fn();
const setSessionCookie = vi.fn();
vi.mock('@/lib/server/http', () => ({
  authOr401: (...args: unknown[]) => authOr401(...args),
  setSessionCookie: (...args: unknown[]) => setSessionCookie(...args),
}));

// The upload routes read and write files: mocked so no case touches disk.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: (...args: unknown[]) => readFile(...args),
    writeFile: (...args: unknown[]) => writeFile(...args),
    mkdir: (...args: unknown[]) => mkdir(...args),
    unlink: (...args: unknown[]) => unlink(...args),
  };
});

// The transcription service would call Whisper / yt-dlp: stubbed out.
vi.mock('@/lib/server/transcribe', () => ({
  transcribeBuffer: (...args: unknown[]) => transcribeBuffer(...args),
  transcribeYouTube: (...args: unknown[]) => transcribeYouTube(...args),
  youtubeToolsAvailable: (...args: unknown[]) => youtubeToolsAvailable(...args),
  TranscribeError: class TranscribeError extends Error {},
}));

// The AI route calls a paid model: stubbed so no test reaches the network. A
// ProviderConfigError the route can recognise is part of the fake module.
const getProvider = vi.fn();
const extractJson = vi.fn();
vi.mock('@/lib/server/provider', () => ({
  getProvider: (...args: unknown[]) => getProvider(...args),
  extractJson: (...args: unknown[]) => extractJson(...args),
  ProviderConfigError: class ProviderConfigError extends Error {},
}));

import * as sessionsRoute from '@/app/api/sessions/route';
import * as sessionsEndRoute from '@/app/api/sessions/end/route';
import * as attemptsRoute from '@/app/api/attempts/route';
import * as reviewTodayRoute from '@/app/api/review/today/route';
import * as lecturesRoute from '@/app/api/lectures/route';
import * as audioRoute from '@/app/api/audio/[name]/route';
import * as transcribeRoute from '@/app/api/transcribe/route';
import * as decksRoute from '@/app/api/cards/decks/route';
import * as aiRoute from '@/app/api/ai/route';
import * as registerRoute from '@/app/api/auth/register/route';
import * as loginRoute from '@/app/api/auth/login/route';
import { allow } from '@/lib/server/ratelimit';
import { ProviderConfigError } from '@/lib/server/provider';

const prismaMocks = [
  sessionFindMany,
  sessionFindFirst,
  sessionCreate,
  sessionUpdate,
  attemptFindMany,
  attemptCreate,
  userCardFindMany,
  userCardCount,
  lectureFindMany,
  lectureFindFirst,
  lectureCreate,
  lectureUpdate,
  lectureDelete,
  aiUsageFindUnique,
  aiUsageUpsert,
  userFindUnique,
  userCount,
];

const fsMocks = [readFile, writeFile, mkdir, unlink];

interface WhereClause {
  id?: string;
  userId?: string;
  type?: string;
  audioUrl?: string;
  sessionId?: string | { in: string[] };
  cardId?: { in: string[] };
  at?: { gte: Date };
  firstReview?: { gte: Date };
}

interface QueryArgs {
  where?: WhereClause;
  select?: Record<string, boolean>;
  include?: { segments?: boolean };
  data?: Record<string, unknown>;
}

interface FakeSegment {
  id: string;
  order: number;
  start: number;
  end: number;
  text: string;
}

interface FakeLecture {
  id: string;
  userId: string;
  title: string;
  audioUrl: string | null;
  createdAt: Date;
  segments: FakeSegment[];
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

// u1 owns lec-own; u2 owns lec-other. Each lecture points at one uploaded audio
// file, so the audio route can be checked for cross-user access.
const LECTURES: FakeLecture[] = [
  {
    id: 'lec-own',
    userId: 'u1',
    title: 'My lecture',
    audioUrl: '/api/audio/my-audio.mp3',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    segments: [{ id: 'seg-own', order: 0, start: 0, end: 1, text: 'hello' }],
  },
  {
    id: 'lec-other',
    userId: 'u2',
    title: 'Their lecture',
    audioUrl: '/api/audio/their-audio.mp3',
    createdAt: new Date('2026-01-02T00:00:00.000Z'),
    segments: [{ id: 'seg-other', order: 0, start: 0, end: 1, text: 'world' }],
  },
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

function matchesLecture(row: FakeLecture, where: WhereClause): boolean {
  if (where.id !== undefined && row.id !== where.id) return false;
  if (where.userId !== undefined && row.userId !== where.userId) return false;
  if (where.audioUrl !== undefined && row.audioUrl !== where.audioUrl) return false;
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

/** Applies `select` and `include` the way Prisma would. */
function lectureProjection(row: FakeLecture, args: QueryArgs): Record<string, unknown> {
  if (args.select) return project(row, args.select);
  const segments = args.include?.segments ? row.segments.map((s) => ({ ...s })) : [];
  return { ...row, segments };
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
  lectureFindMany.mockImplementation(async (args: QueryArgs = {}) => {
    const where = args.where ?? {};
    return LECTURES.filter((row) => matchesLecture(row, where)).map((row) => lectureProjection(row, args));
  });
  lectureFindFirst.mockImplementation(async (args: QueryArgs = {}) => {
    const where = args.where ?? {};
    const row = LECTURES.find((candidate) => matchesLecture(candidate, where));
    return row ? lectureProjection(row, args) : null;
  });
  lectureCreate.mockImplementation(async (args: QueryArgs = {}) => {
    const data = args.data ?? {};
    const created = (data.segments as { create?: FakeSegment[] } | undefined)?.create ?? [];
    return {
      id: data.id,
      userId: data.userId,
      title: data.title,
      audioUrl: data.audioUrl ?? null,
      createdAt: data.createdAt,
      segments: created.map((s) => ({ ...s })),
    };
  });
  lectureUpdate.mockImplementation(async (args: QueryArgs = {}) => {
    const base = LECTURES.find((row) => row.id === args.where?.id) ?? LECTURES[0];
    return { ...base, ...(args.data ?? {}), segments: base.segments.map((s) => ({ ...s })) };
  });
  lectureDelete.mockImplementation(async (args: QueryArgs = {}) => {
    const base = LECTURES.find((row) => row.id === args.where?.id) ?? LECTURES[0];
    return { ...base, segments: base.segments.map((s) => ({ ...s })) };
  });
}

function makeRequest(url: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): NextRequest {
  return new NextRequest(new URL(url, 'http://localhost'), {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** A multipart request, for the audio upload path. */
function makeUploadRequest(url: string, form: FormData): NextRequest {
  return new NextRequest(new URL(url, 'http://localhost'), { method: 'POST', body: form });
}

function signIn(): void {
  authOr401.mockResolvedValue({ id: 'u1', username: 'alice' });
}

function signOut(): void {
  authOr401.mockResolvedValue(NextResponse.json({ error: 'Not signed in.' }, { status: 401 }));
}

beforeEach(() => {
  for (const mock of prismaMocks) mock.mockReset();
  // A fresh day is free, so both metered routes proceed unless a case says otherwise.
  aiUsageFindUnique.mockResolvedValue(null);
  aiUsageUpsert.mockResolvedValue({});
  // An install that already has an account, which is what the registration gate checks.
  userCount.mockResolvedValue(1);
  for (const mock of fsMocks) mock.mockReset();
  authOr401.mockReset();
  installPrismaFakes();
  readFile.mockResolvedValue(Buffer.from('AUDIO-BYTES'));
  writeFile.mockResolvedValue(undefined);
  mkdir.mockResolvedValue(undefined);
  unlink.mockResolvedValue(undefined);
  transcribeBuffer.mockResolvedValue([{ start: 0, end: 1, text: 'hello' }]);
  transcribeYouTube.mockResolvedValue([{ start: 0, end: 1, text: 'hello' }]);
  youtubeToolsAvailable.mockResolvedValue(true);
});

describe('route authorization', () => {
  it('returns 401 from all nine entry points and calls no prisma method', async () => {
    signOut();
    const entryPoints: (() => Promise<Response>)[] = [
      () => sessionsRoute.GET(makeRequest('/api/sessions')),
      () => sessionsRoute.POST(makeRequest('/api/sessions', newSession)),
      () => sessionsEndRoute.POST(makeRequest('/api/sessions/end', { sessionId: 's-own' })),
      () => attemptsRoute.GET(makeRequest('/api/attempts')),
      () => attemptsRoute.POST(makeRequest('/api/attempts', newAttempt)),
      () => reviewTodayRoute.GET(makeRequest('/api/review/today')),
      () => lecturesRoute.GET(makeRequest('/api/lectures')),
      () => audioRoute.GET(makeRequest('/api/audio/my-audio.mp3'), { params: { name: 'my-audio.mp3' } }),
      () => transcribeRoute.POST(makeRequest('/api/transcribe', { url: 'https://www.youtube.com/watch?v=abc' })),
    ];
    for (const call of entryPoints) {
      const res = await call();
      expect(res.status).toBe(401);
    }
    expect(authOr401).toHaveBeenCalledTimes(9);
    expect(prismaMocks.flatMap((mock) => mock.mock.calls)).toHaveLength(0);
    expect(fsMocks.flatMap((mock) => mock.mock.calls)).toHaveLength(0);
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

  it('serves the caller own audio file through the ownership query', async () => {
    signIn();
    const res = await audioRoute.GET(makeRequest('/api/audio/my-audio.mp3'), {
      params: { name: 'my-audio.mp3' },
    });
    expect(res.status).toBe(200);
    expect(lectureFindFirst).toHaveBeenCalledWith({
      where: { userId: 'u1', audioUrl: '/api/audio/my-audio.mp3' },
      select: { id: true },
    });
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(res.headers.get('content-type')).toBe('audio/mpeg');
  });

  it('refuses another user audio file and reads no file', async () => {
    signIn();
    const res = await audioRoute.GET(makeRequest('/api/audio/their-audio.mp3'), {
      params: { name: 'their-audio.mp3' },
    });
    expect(res.status).toBe(404);
    expect(readFile).not.toHaveBeenCalled();
  });

  it('refuses path-traversal file names and reads no file', async () => {
    signIn();
    for (const name of ['..', '../prisma/dev.db', 'sub/dir.mp3']) {
      const res = await audioRoute.GET(makeRequest('/api/audio/x'), { params: { name } });
      expect(res.status, name).toBe(400);
    }
    expect(lectureFindFirst).not.toHaveBeenCalled();
    expect(readFile).not.toHaveBeenCalled();
  });

  it('lists only the caller own lectures', async () => {
    signIn();
    const res = await lecturesRoute.GET(makeRequest('/api/lectures'));
    expect(res.status).toBe(200);
    expect(lectureFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 'u1' }) }),
    );
    const body = (await res.json()) as { id: string }[];
    expect(body.map((row) => row.id)).toEqual(['lec-own']);
  });

  it('refuses to read, rename or delete another user lecture and writes nothing', async () => {
    signIn();
    const read = await lecturesRoute.GET(makeRequest('/api/lectures?id=lec-other'));
    expect(read.status).toBe(404);

    const rename = await lecturesRoute.PUT(
      makeRequest('/api/lectures', { id: 'lec-other', title: 'hijacked' }, 'PUT'),
    );
    expect(rename.status).toBe(404);
    expect(lectureUpdate).not.toHaveBeenCalled();

    const remove = await lecturesRoute.DELETE(
      makeRequest('/api/lectures?id=lec-other', undefined, 'DELETE'),
    );
    expect(remove.status).toBe(404);
    expect(lectureDelete).not.toHaveBeenCalled();
    expect(unlink).not.toHaveBeenCalled();
  });

  it('lets the caller read, rename and delete their own lecture', async () => {
    signIn();
    const read = await lecturesRoute.GET(makeRequest('/api/lectures?id=lec-own'));
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ id: 'lec-own', title: 'My lecture' });

    const rename = await lecturesRoute.PUT(
      makeRequest('/api/lectures', { id: 'lec-own', title: 'Renamed' }, 'PUT'),
    );
    expect(rename.status).toBe(200);
    expect(lectureUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'lec-own' }, data: { title: 'Renamed' } }),
    );

    const remove = await lecturesRoute.DELETE(
      makeRequest('/api/lectures?id=lec-own', undefined, 'DELETE'),
    );
    expect(remove.status).toBe(200);
    expect(lectureDelete).toHaveBeenCalledWith({ where: { id: 'lec-own' } });
    expect(unlink).toHaveBeenCalledTimes(1);
  });

  it('stamps the caller as the owner of a transcribed lecture', async () => {
    signIn();
    const res = await transcribeRoute.POST(
      makeRequest('/api/transcribe', { url: 'https://www.youtube.com/watch?v=abc' }),
    );
    expect(res.status).toBe(200);
    expect(lectureCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: 'u1' }) }),
    );
  });

  it('stamps the caller as the owner of an uploaded lecture', async () => {
    signIn();
    const form = new FormData();
    form.append('file', new File([new Uint8Array([1, 2, 3])], 'lesson.mp3', { type: 'audio/mpeg' }));
    const res = await transcribeRoute.POST(makeUploadRequest('/api/transcribe', form));
    expect(res.status).toBe(200);
    expect(lectureCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: 'u1' }) }),
    );
  });
});

// Task 10: the daily allowance rule is "validate, then configure, then charge, then
// call the model". These cases pin that order: a 400 or a 503 must never be charged.
describe('/api/ai daily allowance', () => {
  const provider = { chat: vi.fn(), stream: vi.fn() };

  beforeEach(() => {
    getProvider.mockReset();
    extractJson.mockReset();
    extractJson.mockReturnValue({ ok: true });
    provider.chat.mockReset();
    provider.stream.mockReset();
    provider.chat.mockResolvedValue('{"ok":true}');
    getProvider.mockReturnValue(provider);
  });

  const callAI = (body: unknown) => aiRoute.POST(makeRequest('/api/ai', body));

  it('rejects an unknown action with 400 without charging', async () => {
    signIn();
    const res = await callAI({ action: 'not-an-action', text: 'hello' });
    expect(res.status).toBe(400);
    expect(aiUsageUpsert).not.toHaveBeenCalled();
  });

  it('rejects reading-annotate without text with 400 without charging', async () => {
    signIn();
    const res = await callAI({ action: 'reading-annotate', text: '   ' });
    expect(res.status).toBe(400);
    expect(aiUsageUpsert).not.toHaveBeenCalled();
  });

  it('rejects speaking-extract without messages with 400 without charging', async () => {
    signIn();
    const res = await callAI({ action: 'speaking-extract', messages: [] });
    expect(res.status).toBe(400);
    expect(aiUsageUpsert).not.toHaveBeenCalled();
  });

  it('reports a missing provider with 503 without charging', async () => {
    signIn();
    getProvider.mockImplementation(() => {
      throw new ProviderConfigError('Missing model credentials');
    });
    const res = await callAI({ action: 'reading-annotate', text: 'hello' });
    expect(res.status).toBe(503);
    expect(aiUsageUpsert).not.toHaveBeenCalled();
  });

  it('charges once and answers 200 for a well-formed request', async () => {
    signIn();
    const res = await callAI({ action: 'reading-annotate', text: 'hello' });
    expect(res.status).toBe(200);
    expect(aiUsageUpsert).toHaveBeenCalledTimes(1);
  });

  it('refuses with 429 and the limit in the body once the day is spent', async () => {
    signIn();
    aiUsageFindUnique.mockResolvedValue({ count: 20 });
    const res = await callAI({ action: 'reading-annotate', text: 'hello' });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: 'Daily AI limit reached (20 per day). Try again tomorrow.',
      remaining: 0,
      limit: 20,
    });
    expect(aiUsageUpsert).not.toHaveBeenCalled();
  });
});

// Task 13 / C1: a default deployment has no client address. Next 14.2 never fills
// req.ip and .env.example ships TRUST_PROXY empty, so every request used to land in the
// 'unknown' branch — the very branch that skipped the address bucket. Both endpoints now
// fall back to a shared global bucket instead of none at all.
describe('auth endpoints with no client address', () => {
  const REGISTER = '/api/auth/register';
  const LOGIN = '/api/auth/login';
  // Fails the username rule, so a request stops before any database work or hashing:
  // what is left to observe is the rate-limit decision alone.
  const badCredentials = { username: 'a', password: 'short' };

  function authRequest(pathname: string, headers: Record<string, string> = {}): NextRequest {
    return new NextRequest(new URL(pathname, 'http://localhost'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(badCredentials),
    });
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('meters registration through the global bucket', async () => {
    vi.stubEnv('TRUST_PROXY', '');
    // The gate is not what these cases measure: sign-up is opened explicitly.
    vi.stubEnv('REGISTRATION_OPEN', '1');
    // Twenty an hour is the whole fallback allowance: the first twenty are answered by
    // the input rules, the twenty-first by the limiter.
    for (let i = 1; i <= 20; i += 1) {
      const res = await registerRoute.POST(authRequest(REGISTER));
      expect(res.status, `attempt ${i}`).toBe(400);
    }
    const blocked = await registerRoute.POST(authRequest(REGISTER));
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: 'Too many registrations from this address.' });
  });

  it('still meters a known address by its own bucket', async () => {
    vi.stubEnv('TRUST_PROXY', '1');
    vi.stubEnv('REGISTRATION_OPEN', '1');
    // The global bucket is spent by the case above; a real address gets its own key and
    // must not inherit that.
    const res = await registerRoute.POST(authRequest(REGISTER, { 'x-forwarded-for': '203.0.113.9' }));
    expect(res.status).toBe(400);
  });

  it('refuses sign-in through the global bucket whatever the username', async () => {
    vi.stubEnv('TRUST_PROXY', '');
    // A fresh username only ever dodged the per-username bucket, and the per-address
    // bucket did not apply, so this is the bucket that actually defends the endpoint.
    for (let i = 0; i < 200; i += 1) expect(allow('login:global', 200, 15 * 60 * 1000)).toBe(true);
    const res = await loginRoute.POST(authRequest(LOGIN));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'Too many sign-in attempts. Try again later.' });
    // Refused before the lookup and before any password hashing.
    expect(userFindUnique).not.toHaveBeenCalled();
  });
});

// Task 13 / I6: an upload with no content-length used to reach req.formData() and be
// buffered whole before the 25 MB check, so a chunked client could exhaust memory.
describe('transcribe upload cap', () => {
  // The module-level reset does not cover the transcription spies: they keep their call
  // history for the whole file, so this case starts from a clean slate.
  beforeEach(() => {
    transcribeBuffer.mockClear();
    writeFile.mockClear();
    lectureCreate.mockClear();
  });

  it('refuses an oversized upload without buffering it', async () => {
    signIn();
    // 26 MB of audio: past the 25 MB limit plus the one-megabyte envelope allowance.
    const form = new FormData();
    form.append('file', new File([new Uint8Array(26 * 1024 * 1024)], 'big.mp3', { type: 'audio/mpeg' }));
    const req = makeUploadRequest('/api/transcribe', form);
    expect(req.headers.get('content-length')).toBeNull();
    const res = await transcribeRoute.POST(req);
    expect(res.status).toBe(413);
    expect(transcribeBuffer).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
    expect(lectureCreate).not.toHaveBeenCalled();
  });
});

describe('transcribe allowance and duration', () => {
  beforeEach(() => {
    transcribeBuffer.mockClear();
    transcribeYouTube.mockClear();
    aiUsageUpsert.mockClear();
    aiUsageFindUnique.mockResolvedValue(null);
    writeFile.mockClear();
    lectureCreate.mockClear();
  });

  function uploadForm(extra?: (form: FormData) => void): FormData {
    const form = new FormData();
    form.append('file', new File([new Uint8Array([1, 2, 3])], 'lesson.mp3', { type: 'audio/mpeg' }));
    extra?.(form);
    return form;
  }

  it('does not charge when the provider fails', async () => {
    signIn();
    transcribeBuffer.mockRejectedValue(new Error('provider down'));
    const res = await transcribeRoute.POST(makeUploadRequest('/api/transcribe', uploadForm()));
    expect(res.status).toBe(500);
    expect(aiUsageUpsert).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
    expect(lectureCreate).not.toHaveBeenCalled();
  });

  it('charges once after a successful transcription', async () => {
    signIn();
    const res = await transcribeRoute.POST(makeUploadRequest('/api/transcribe', uploadForm()));
    expect(res.status).toBe(200);
    expect(aiUsageUpsert).toHaveBeenCalledTimes(1);
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(lectureCreate).toHaveBeenCalledTimes(1);
  });

  it('refuses with 429 before calling the provider once the day is spent', async () => {
    signIn();
    aiUsageFindUnique.mockResolvedValue({ count: 5 });
    const res = await transcribeRoute.POST(makeUploadRequest('/api/transcribe', uploadForm()));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: 'Daily transcription limit reached (5 per day). Try again tomorrow.',
      remaining: 0,
      limit: 5,
    });
    expect(transcribeBuffer).not.toHaveBeenCalled();
    expect(aiUsageUpsert).not.toHaveBeenCalled();
  });

  it('passes the audio length the browser read to the transcription service', async () => {
    signIn();
    await transcribeRoute.POST(
      makeUploadRequest('/api/transcribe', uploadForm((form) => form.append('duration', '12.5'))),
    );
    expect(transcribeBuffer).toHaveBeenCalledWith(expect.anything(), 'lesson.mp3', 'audio/mpeg', {
      duration: 12.5,
    });
  });

  it('ignores a duration that is not a usable number', async () => {
    signIn();
    await transcribeRoute.POST(
      makeUploadRequest('/api/transcribe', uploadForm((form) => form.append('duration', 'not-a-number'))),
    );
    expect(transcribeBuffer).toHaveBeenCalledWith(expect.anything(), 'lesson.mp3', 'audio/mpeg', {
      duration: undefined,
    });
  });
});

describe('transcribe audio cleanup', () => {
  beforeEach(() => {
    transcribeBuffer.mockClear();
    writeFile.mockClear();
    unlink.mockClear();
    lectureCreate.mockClear();
  });

  function uploadForm(): FormData {
    const form = new FormData();
    form.append('file', new File([new Uint8Array([1, 2, 3])], 'lesson.mp3', { type: 'audio/mpeg' }));
    return form;
  }

  it('deletes the stored audio when the lecture row fails to land', async () => {
    signIn();
    lectureCreate.mockRejectedValueOnce(new Error('database is locked'));
    const res = await transcribeRoute.POST(makeUploadRequest('/api/transcribe', uploadForm()));
    expect(res.status).toBe(500);
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(unlink).toHaveBeenCalledTimes(1);
    expect(unlink.mock.calls[0][0]).toBe(writeFile.mock.calls[0][0]);
  });

  it('keeps the stored audio when the lecture lands', async () => {
    signIn();
    const res = await transcribeRoute.POST(makeUploadRequest('/api/transcribe', uploadForm()));
    expect(res.status).toBe(200);
    expect(unlink).not.toHaveBeenCalled();
  });
});

describe('deck counts', () => {
  beforeEach(() => {
    cardGroupBy.mockReset();
    cardGroupBy.mockResolvedValue([
      { source: 'awl', _count: { _all: 549 } },
      { source: 'manual', _count: { _all: 2 } },
    ]);
  });

  it('returns per-deck counts without shipping the cards', async () => {
    signIn();
    const res = await decksRoute.GET(makeRequest('/api/cards/decks'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ awl: 549, manual: 2 });
    const arg = cardGroupBy.mock.calls[0][0] as { by: string[]; where: unknown };
    expect(arg.by).toEqual(['source']);
    expect(arg.where).toEqual({ OR: [{ ownerId: null }, { ownerId: 'u1' }] });
  });

  it('refuses without a session', async () => {
    signOut();
    const res = await decksRoute.GET(makeRequest('/api/cards/decks'));
    expect(res.status).toBe(401);
    expect(cardGroupBy).not.toHaveBeenCalled();
  });
});

describe('transcribe capability probe', () => {
  beforeEach(() => {
    youtubeToolsAvailable.mockClear();
  });

  it('tells the page whether YouTube transcription can run here', async () => {
    signIn();
    youtubeToolsAvailable.mockResolvedValue(false);
    const res = await transcribeRoute.GET(makeRequest('/api/transcribe'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ youtube: false });
  });

  it('refuses the probe without a session', async () => {
    signOut();
    const res = await transcribeRoute.GET(makeRequest('/api/transcribe'));
    expect(res.status).toBe(401);
    expect(youtubeToolsAvailable).not.toHaveBeenCalled();
  });
});

// P0: open sign-up turns the daily AI and transcription allowance into a farm on the
// operator's key, so registration is closed by default once an account exists.
describe('registration policy', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function registerRequest(body: Record<string, unknown>, ip: string): NextRequest {
    return new NextRequest(new URL('/api/auth/register', 'http://localhost'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify(body),
    });
  }

  // Fails the input rules, so reaching them proves the gate let the request through.
  const bad = { username: 'a', password: 'short' };

  beforeEach(() => {
    vi.stubEnv('TRUST_PROXY', '1');
    vi.stubEnv('REGISTRATION_OPEN', '');
    vi.stubEnv('REGISTRATION_CODE', '');
    userCount.mockResolvedValue(1);
    userFindUnique.mockClear();
  });

  it('is closed by default once an account exists', async () => {
    const res = await registerRoute.POST(registerRequest(bad, '198.51.100.1'));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Registration is closed.' });
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it('still bootstraps an install that has no account yet', async () => {
    userCount.mockResolvedValue(0);
    const res = await registerRoute.POST(registerRequest(bad, '198.51.100.2'));
    expect(res.status).toBe(400);
  });

  it('requires the invite code when one is configured', async () => {
    vi.stubEnv('REGISTRATION_CODE', 'let-me-in');
    const wrong = await registerRoute.POST(registerRequest({ ...bad, code: 'nope' }, '198.51.100.3'));
    expect(wrong.status).toBe(403);
    expect(await wrong.json()).toEqual({ error: 'A valid invite code is required.' });

    const right = await registerRoute.POST(
      registerRequest({ ...bad, code: 'let-me-in' }, '198.51.100.4'),
    );
    expect(right.status).toBe(400);
  });

  it('stays open when REGISTRATION_OPEN is set', async () => {
    vi.stubEnv('REGISTRATION_OPEN', '1');
    const res = await registerRoute.POST(registerRequest(bad, '198.51.100.5'));
    expect(res.status).toBe(400);
    expect(userCount).not.toHaveBeenCalled();
  });
});

// P1: the player seeks inside the file, which needs range support, and every audio
// request used to scan the lecture table for (userId, audioUrl).
describe('audio range requests', () => {
  beforeEach(() => {
    readFile.mockClear();
    readFile.mockResolvedValue(Buffer.from('AUDIO-BYTES'));
  });

  function audioRequest(headers: Record<string, string> = {}): NextRequest {
    return new NextRequest(new URL('/api/audio/my-audio.mp3', 'http://localhost'), {
      method: 'GET',
      headers,
    });
  }

  const get = (headers?: Record<string, string>) =>
    audioRoute.GET(audioRequest(headers), { params: { name: 'my-audio.mp3' } });

  it('advertises ranges and sends the whole file when none is asked for', async () => {
    signIn();
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-length')).toBe('11');
    expect(await res.text()).toBe('AUDIO-BYTES');
  });

  it('answers a closed range with 206 and the requested slice', async () => {
    signIn();
    const res = await get({ range: 'bytes=0-4' });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 0-4/11');
    expect(res.headers.get('content-length')).toBe('5');
    expect(await res.text()).toBe('AUDIO');
  });

  it('answers an open-ended range to the end of the file', async () => {
    signIn();
    const res = await get({ range: 'bytes=6-' });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 6-10/11');
    expect(await res.text()).toBe('BYTES');
  });

  it('answers a suffix range with the last bytes', async () => {
    signIn();
    const res = await get({ range: 'bytes=-5' });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 6-10/11');
    expect(await res.text()).toBe('BYTES');
  });

  it('clamps an end past the file instead of failing', async () => {
    signIn();
    const res = await get({ range: 'bytes=8-999' });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 8-10/11');
    expect(await res.text()).toBe('TES');
  });

  it('refuses an unsatisfiable or malformed range with 416', async () => {
    signIn();
    for (const range of ['bytes=99-', 'bytes=5-2', 'bytes=abc', 'bytes=-']) {
      const res = await get({ range });
      expect(res.status, range).toBe(416);
      expect(res.headers.get('content-range'), range).toBe('bytes */11');
    }
  });

  it('still refuses a file the caller does not own', async () => {
    signIn();
    const res = await audioRoute.GET(audioRequest({ range: 'bytes=0-4' }), {
      params: { name: 'their-audio.mp3' },
    });
    expect(res.status).toBe(404);
    expect(readFile).not.toHaveBeenCalled();
  });
});

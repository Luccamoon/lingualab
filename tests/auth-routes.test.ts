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

// Lectures and the audio files they reference.
const lectureFindMany = vi.fn();
const lectureFindFirst = vi.fn();
const lectureCreate = vi.fn();
const lectureUpdate = vi.fn();
const lectureDelete = vi.fn();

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
  },
}));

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
  for (const mock of fsMocks) mock.mockReset();
  authOr401.mockReset();
  installPrismaFakes();
  readFile.mockResolvedValue(Buffer.from('AUDIO-BYTES'));
  writeFile.mockResolvedValue(undefined);
  mkdir.mockResolvedValue(undefined);
  unlink.mockResolvedValue(undefined);
  transcribeBuffer.mockResolvedValue([{ start: 0, end: 1, text: 'hello' }]);
  transcribeYouTube.mockResolvedValue([{ start: 0, end: 1, text: 'hello' }]);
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

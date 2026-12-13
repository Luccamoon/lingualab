// Session/attempt data access — backed by the Prisma API.
import type { Attempt, Session } from '../types';
import { newId, nowIso } from '../lib/id';
import { createAttempt, createSession, endSessionApi } from './client';

export async function startSession(type: Session['type']): Promise<Session> {
  const session: Session = {
    id: newId('sess-'),
    type,
    startedAt: nowIso(),
    metrics: { seen: 0, correct: 0, accuracy: 100 },
  };
  return createSession(session);
}

export async function recordAttempt(
  sessionId: string,
  data: Omit<Attempt, 'id' | 'sessionId' | 'at'>,
): Promise<Attempt> {
  const attempt: Attempt = { ...data, id: newId('att-'), sessionId, at: nowIso() };
  return createAttempt(attempt);
}

export async function endSession(sessionId: string): Promise<Session | undefined> {
  return endSessionApi(sessionId);
}

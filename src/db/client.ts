// Client-side data access. Replaces the old Dexie layer: every call hits the
// Next.js API routes backed by Prisma + SQLite. Signatures mirror the old db
// functions so the UI hooks stay unchanged.
import type { Attempt, Card, Session, SettingRow, WordbookEntry } from '../types';
import type { Rating } from '../lib/srs';
import type { Backup } from './backup';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// ---- cards ----
export async function fetchCards(source?: string): Promise<Card[]> {
  const url = source ? `/api/cards?source=${encodeURIComponent(source)}` : '/api/cards';
  return json<Card[]>(await fetch(url));
}

export async function createCard(card: Card): Promise<Card> {
  return json<Card>(await post('/api/cards', card));
}

export async function removeCard(id: string): Promise<void> {
  await json(await fetch(`/api/cards?id=${encodeURIComponent(id)}`, { method: 'DELETE' }));
}

export async function gradeCardApi(cardId: string, rating: Rating): Promise<Card> {
  return json<Card>(await post('/api/cards/grade', { cardId, rating }));
}

export async function missedWordApi(entry: {
  surface: string;
  translation?: string;
  phonetic?: string;
  context?: string;
}): Promise<Card> {
  return json<Card>(await post('/api/cards/missed', entry));
}

export async function importWordbookApi(entries: WordbookEntry[]): Promise<number> {
  const { added } = await json<{ added: number }>(await post('/api/wordbook/import', entries));
  return added;
}

// ---- sessions ----
export async function fetchSessions(): Promise<Session[]> {
  return json<Session[]>(await fetch('/api/sessions'));
}

export async function createSession(session: Session): Promise<Session> {
  return json<Session>(await post('/api/sessions', session));
}

export async function endSessionApi(sessionId: string): Promise<Session> {
  return json<Session>(await post('/api/sessions/end', { sessionId }));
}

// ---- attempts ----
export async function fetchAttempts(sessionId?: string): Promise<Attempt[]> {
  const url = sessionId ? `/api/attempts?sessionId=${encodeURIComponent(sessionId)}` : '/api/attempts';
  return json<Attempt[]>(await fetch(url));
}

export async function createAttempt(attempt: Attempt): Promise<Attempt> {
  return json<Attempt>(await post('/api/attempts', attempt));
}

// ---- review ----
/**
 * Today's review counters since `since` (local midnight):
 * - reviewedToday: ratings in review sessions on cards first seen before today
 * - newToday: cards that got their first grading today (drill or review)
 */
export async function fetchReviewToday(since: Date): Promise<{ reviewedToday: number; newToday: number }> {
  return json<{ reviewedToday: number; newToday: number }>(
    await fetch(`/api/review/today?since=${encodeURIComponent(since.toISOString())}`),
  );
}

// ---- settings ----
export async function fetchSettings(): Promise<SettingRow[]> {
  return json<SettingRow[]>(await fetch('/api/settings'));
}

export async function putSetting(key: string, value: unknown): Promise<void> {
  await json(await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value }) }));
}

// ---- lectures ----
export async function fetchLectures(): Promise<import('../types').Lecture[]> {
  return json(await fetch('/api/lectures'));
}

export async function fetchLecture(id: string): Promise<import('../types').Lecture> {
  return json(await fetch(`/api/lectures?id=${encodeURIComponent(id)}`));
}

export async function renameLectureApi(id: string, title: string): Promise<import('../types').Lecture> {
  return json(await fetch('/api/lectures', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, title }) }));
}

export async function deleteLectureApi(id: string): Promise<void> {
  await json(await fetch(`/api/lectures?id=${encodeURIComponent(id)}`, { method: 'DELETE' }));
}

// ---- backup ----
export async function exportBackupApi(): Promise<Backup> {
  return json<Backup>(await fetch('/api/backup'));
}

export async function importBackupApi(backup: Backup): Promise<void> {
  await json(await post('/api/backup', backup));
}

/** Local calendar day, sent with metered requests so the allowance resets at local midnight. */
export function localDayHeader(): Record<string, string> {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return { 'x-lingualab-day': `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` };
}

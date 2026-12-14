// Client-side data access. Replaces the old Dexie layer: every call hits the
// Next.js API routes backed by Prisma + SQLite. Signatures mirror the old db
// functions so the UI hooks stay unchanged.
import type { Attempt, Card, Session, SettingRow, WordbookEntry } from '../types';
import type { Rating } from '../lib/srs';
import type { Backup } from './backup';

/**
 * A data or metered route answered 401: the session is gone, so the gate must show the sign-in form.
 * Auth endpoints deliberately never call this: a wrong password must not send the form away.
 */
export function notifyUnauthorized(res: Response): void {
  if (res.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('lingualab:unauthorized'));
  }
}

/** Turn a failed response into an Error carrying the server's message when it has one. */
async function errorFrom(res: Response): Promise<Error> {
  let message = `Request failed (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body.error) message = body.error;
  } catch {
    // ignore parse errors
  }
  return new Error(message);
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    notifyUnauthorized(res);
    throw await errorFrom(res);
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

/** Per-deck card counts, without downloading the cards themselves. */
export async function fetchDeckCounts(): Promise<Record<string, number>> {
  return json<Record<string, number>>(await fetch('/api/cards/decks'));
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

// ---- auth ----
export interface AuthUser {
  id: string;
  username: string;
}

/** The signed-in user, or null when there is no live session. */
export async function fetchMe(): Promise<AuthUser | null> {
  const res = await fetch('/api/auth/me', { cache: 'no-store' });
  if (res.status === 401) return null;
  return json<AuthUser>(res);
}

/** Sign-in and registration report their own errors, so they bypass json()'s 401 event. */
async function authPost(url: string, body: unknown): Promise<AuthUser> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as AuthUser;
}

export const loginApi = (username: string, password: string): Promise<AuthUser> =>
  authPost('/api/auth/login', { username, password });

export const registerApi = (username: string, password: string): Promise<AuthUser> =>
  authPost('/api/auth/register', { username, password });

export async function logoutApi(): Promise<void> {
  const res = await fetch('/api/auth/logout', { method: 'POST' });
  if (!res.ok) throw await errorFrom(res);
}

// Must match openQueue() in public/sw.js.
const OFFLINE_DB = 'lingualab-offline';
const OFFLINE_STORE = 'writes';

/**
 * Drop every cached response and every queued offline write (used on sign-in and sign-out).
 * Returns false when any step failed, so the caller can tell the user instead of looking idle.
 */
export async function clearLocalData(): Promise<boolean> {
  let ok = true;

  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch (err) {
    console.warn('Could not clear the cached responses', err);
    ok = false;
  }

  try {
    const cleared = await new Promise<boolean>((resolve) => {
      const open = indexedDB.open(OFFLINE_DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(OFFLINE_STORE, { keyPath: 'id', autoIncrement: true });
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(OFFLINE_STORE, 'readwrite');
        tx.objectStore(OFFLINE_STORE).clear();
        tx.oncomplete = () => {
          db.close();
          resolve(true);
        };
        tx.onerror = () => {
          db.close();
          resolve(false);
        };
      };
      open.onerror = () => resolve(false);
    });
    if (!cleared) {
      console.warn('Could not clear the queued offline writes');
      ok = false;
    }
  } catch (err) {
    console.warn('Could not clear the queued offline writes', err);
    ok = false;
  }

  try {
    navigator.serviceWorker?.controller?.postMessage('clear-caches');
  } catch (err) {
    console.warn('Could not ask the service worker to clear its caches', err);
    ok = false;
  }

  return ok;
}

// Structural validation for a v2 backup. Shared by the client importer and the
// /api/backup route, so a malformed file is refused before any database work.
import type { Attempt, Card, Lecture, Session, SettingRow, SrsState } from '../types';

export interface BackupProgress {
  cardId: string;
  srs: SrsState;
  lastReview?: string;
  firstReview?: string;
}

export interface Backup {
  app: 'lingualab';
  version: 2;
  exportedAt: string;
  /** Only the caller's own cards; built-in decks are shared and never exported. */
  cards: Card[];
  /** Progress on every card, including shared deck cards. */
  progress: BackupProgress[];
  sessions: Session[];
  attempts: Attempt[];
  lectures: Lecture[];
  settings: SettingRow[];
}

const CARD_SOURCES = new Set(['awl', 'business', 'cs-term', 'ielts', 'lecture', 'paper', 'manual']);

function isSrs(value: unknown): value is SrsState {
  const s = value as SrsState | undefined;
  return (
    typeof s?.due === 'string' &&
    typeof s?.interval === 'number' &&
    typeof s?.ease === 'number' &&
    typeof s?.reps === 'number' &&
    typeof s?.lapses === 'number'
  );
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

/**
 * Throw unless `data` is a backup this app can import.
 *
 * Every table the importer touches is checked, not just cards and progress: the
 * route used to reach `backup.sessions[0].metrics` and `lecture.transcript.length`
 * on unvalidated input, so a hand-edited file failed halfway through the
 * transaction with an opaque 500 instead of a 400.
 */
export function validateBackup(data: unknown): Backup {
  if (typeof data !== 'object' || data === null) throw new Error('Backup must be a JSON object.');
  const b = data as Partial<Backup>;
  if (b.app !== 'lingualab') throw new Error('Not a LinguaLab backup file.');
  if (b.version !== 2) {
    throw new Error(
      `Unsupported backup version: ${String(b.version)}. Version 1 backups predate accounts and cannot be imported.`,
    );
  }
  for (const key of ['cards', 'progress', 'sessions', 'attempts', 'lectures', 'settings'] as const) {
    if (!Array.isArray(b[key])) throw new Error(`Backup is missing the "${key}" table.`);
  }
  for (const c of b.cards!) {
    if (!isText(c?.id) || !isText(c?.surface) || !CARD_SOURCES.has(c?.source) || !isSrs(c?.srs)) {
      throw new Error('Backup contains an invalid card entry.');
    }
  }
  for (const p of b.progress!) {
    if (!isText(p?.cardId) || !isSrs(p?.srs)) {
      throw new Error('Backup contains an invalid progress entry.');
    }
  }
  for (const s of b.sessions!) {
    if (
      !isText(s?.id) ||
      !isText(s?.type) ||
      !isText(s?.startedAt) ||
      typeof s?.metrics?.seen !== 'number' ||
      typeof s?.metrics?.correct !== 'number'
    ) {
      throw new Error('Backup contains an invalid session entry.');
    }
  }
  for (const a of b.attempts!) {
    if (!isText(a?.id) || !isText(a?.sessionId) || !isText(a?.cardId) || !isText(a?.at)) {
      throw new Error('Backup contains an invalid attempt entry.');
    }
  }
  for (const l of b.lectures!) {
    if (!isText(l?.id) || !isText(l?.title) || !Array.isArray(l?.transcript)) {
      throw new Error('Backup contains an invalid lecture entry.');
    }
    for (const segment of l.transcript) {
      if (typeof segment?.start !== 'number' || typeof segment?.end !== 'number' || !isText(segment?.text)) {
        throw new Error('Backup contains an invalid lecture segment.');
      }
    }
  }
  for (const s of b.settings!) {
    if (!isText(s?.key)) throw new Error('Backup contains an invalid setting entry.');
  }
  return b as Backup;
}

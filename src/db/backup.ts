// Backup types + validation (client) and export/import via the Prisma API.
// v2 is per-user: it carries the caller's own cards plus their progress on every card.
import type { Attempt, Card, Lecture, Session, SettingRow, SrsState } from '../types';
import { exportBackupApi, importBackupApi } from './client';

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

const CARD_SOURCES = new Set(['awl', 'cs-term', 'ielts', 'lecture', 'paper', 'manual']);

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

export async function exportAll(): Promise<Backup> {
  return exportBackupApi();
}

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
    if (typeof c?.id !== 'string' || typeof c?.surface !== 'string' || !CARD_SOURCES.has(c?.source) || !isSrs(c?.srs)) {
      throw new Error('Backup contains an invalid card entry.');
    }
  }
  for (const p of b.progress!) {
    if (typeof p?.cardId !== 'string' || !isSrs(p?.srs)) {
      throw new Error('Backup contains an invalid progress entry.');
    }
  }
  return b as Backup;
}

export async function importAll(backup: Backup): Promise<void> {
  await importBackupApi(backup);
}

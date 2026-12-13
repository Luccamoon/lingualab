// Backup types + validation (client) and export/import via the Prisma API.
import type { Attempt, Card, Lecture, Session, SettingRow } from '../types';
import { exportBackupApi, importBackupApi } from './client';

export interface Backup {
  app: 'lingualab';
  version: 1;
  exportedAt: string;
  cards: Card[];
  sessions: Session[];
  attempts: Attempt[];
  lectures: Lecture[];
  settings: SettingRow[];
}

const CARD_SOURCES = new Set(['awl', 'cs-term', 'ielts', 'lecture', 'paper', 'manual']);

export async function exportAll(): Promise<Backup> {
  return exportBackupApi();
}

export function validateBackup(data: unknown): Backup {
  if (typeof data !== 'object' || data === null) throw new Error('Backup must be a JSON object.');
  const b = data as Partial<Backup>;
  if (b.app !== 'lingualab') throw new Error('Not a LinguaLab backup file.');
  if (b.version !== 1) throw new Error(`Unsupported backup version: ${String(b.version)}`);
  for (const key of ['cards', 'sessions', 'attempts', 'lectures', 'settings'] as const) {
    if (!Array.isArray(b[key])) throw new Error(`Backup is missing the "${key}" table.`);
  }
  for (const c of b.cards!) {
    if (
      typeof c?.id !== 'string' ||
      typeof c?.surface !== 'string' ||
      !CARD_SOURCES.has(c?.source) ||
      typeof c?.srs?.due !== 'string' ||
      typeof c?.srs?.interval !== 'number' ||
      typeof c?.srs?.ease !== 'number' ||
      typeof c?.srs?.reps !== 'number' ||
      typeof c?.srs?.lapses !== 'number'
    ) {
      throw new Error('Backup contains an invalid card entry.');
    }
  }
  return b as Backup;
}

export async function importAll(backup: Backup): Promise<void> {
  await importBackupApi(backup);
}
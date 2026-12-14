// Backup types + validation (client) and export/import via the Prisma API.
// v2 is per-user: it carries the caller's own cards plus their progress on every card.
//
// The shapes and the validator live in ../lib/backup-validate so the server route can
// validate an upload without pulling this client module into the server bundle.
import { validateBackup, type Backup } from '../lib/backup-validate';
import { exportBackupApi, importBackupApi } from './client';

export type { Backup, BackupProgress } from '../lib/backup-validate';
export { validateBackup };

export async function exportAll(): Promise<Backup> {
  return exportBackupApi();
}

export async function importAll(backup: Backup): Promise<void> {
  await importBackupApi(backup);
}

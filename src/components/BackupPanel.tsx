'use client';

import { useState } from 'react';
import { exportAll, importAll, validateBackup } from '../db/backup';
import { useI18n, Bi } from '../lib/i18n';

export function BackupPanel() {
  const { t } = useI18n();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function handleExport() {
    setError('');
    const backup = await exportAll();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lingualab-backup-${backup.exportedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage(
      `Exported ${backup.cards.length} own cards, ${backup.progress.length} progress rows, ${backup.sessions.length} sessions, ${backup.attempts.length} attempts.`,
    );
  }

  async function handleImport(file: File) {
    setMessage('');
    setError('');
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const backup = validateBackup(parsed);
      const ok = window.confirm(
        `Restore this backup?\n\n${backup.cards.length} cards · ${backup.sessions.length} sessions · ${backup.attempts.length} attempts\n\nThis replaces your own data only. Shared decks and other accounts are untouched.`,
      );
      if (!ok) return;
      await importAll(backup);
      setMessage('Backup restored. All views now reflect the imported data.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    }
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <h2 className="text-sm font-semibold text-zinc-200">{t('Backup & restore')}</h2>
      <p className="mt-1 text-xs text-zinc-500">
        <Bi en="Full JSON export of your own cards, progress, sessions, attempts, lectures and settings. Restoring replaces your own data only; shared decks and other accounts are untouched." />
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          onClick={() => void handleExport()}
          className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-emerald-500/50"
        >
          {t('Export all data (JSON)')}
        </button>
        <label className="cursor-pointer rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-amber-500/50">
          {t('Import backup…')}
          <input
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImport(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {message ? <p className="mt-3 text-sm text-emerald-300">{message}</p> : null}
      {error ? <p className="mt-3 text-sm text-rose-400">{error}</p> : null}
    </div>
  );
}
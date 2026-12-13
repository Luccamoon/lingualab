import type { Attempt } from '../../types';
import type { LiveStats } from '../../lib/typing';
import { StatCard } from '../../components/StatCard';
import { useI18n, Bi } from '../../lib/i18n';
import { DRILL_BATCH_SIZE } from './useDrill';

interface Props {
  stats: LiveStats;
  attempts: Attempt[];
  /** Words still waiting in the deck after this batch, and the deck size. */
  remaining: number;
  total: number;
  onRestart: () => void;
  onExit: () => void;
}

export function DrillSummary({ stats, attempts, remaining, total, onRestart, onExit }: Props) {
  const { t } = useI18n();
  const missed = attempts.filter((a) => !a.correct);
  return (
    <div className="space-y-8">
      <div className="text-center">
        <h2 className="text-2xl font-semibold">{t('Session complete')}</h2>
        <p className="mt-1 text-sm text-zinc-400">
          <Bi en="Missed words were added to your wordbook and scheduled for review." />
        </p>
      </div>

      {total > 0 ? (
        <p className="text-center font-mono text-sm text-zinc-400">
          {t('Deck progress')}: {total - remaining} / {total}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label={t('WPM')} value={stats.wpm} />
        <StatCard label={t('Accuracy')} value={`${stats.accuracy}%`} />
        <StatCard label={t('Words')} value={stats.seen} />
        <StatCard label={t('Correct')} value={stats.correct} />
      </div>

      {missed.length > 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <h3 className="text-sm font-semibold text-rose-300">
            {t('Missed words')} ({missed.length}) → {t('saved to Wordbook')}
          </h3>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {missed.map((a) => (
              <li key={a.id} className="flex items-baseline justify-between rounded-lg bg-zinc-950/60 px-3 py-2">
                <span className="font-mono text-zinc-100">{a.surface}</span>
                <span className="ml-3 truncate font-mono text-xs text-rose-400">
                  {a.skipped ? 'skipped' : a.revealed ? 'revealed' : a.typed || '—'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5 text-center text-emerald-300">
          {t('Perfect run — every word correct.')}
        </div>
      )}

      <div className="flex justify-center gap-3">
        <button
          onClick={onRestart}
          className="rounded-lg bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          {remaining > 0 ? `${t('Next batch')} (${Math.min(remaining, DRILL_BATCH_SIZE)})` : t('Drill again')}
        </button>
        <button
          onClick={onExit}
          className="rounded-lg border border-zinc-700 px-6 py-2.5 text-sm text-zinc-200 hover:border-zinc-500"
        >
          {t('Back to decks')}
        </button>
      </div>
    </div>
  );
}
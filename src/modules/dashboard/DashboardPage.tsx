'use client';

import { useApiQuery } from '../../lib/useApiQuery';
import { fetchCards, fetchSessions } from '../../db/client';
import { StatCard } from '../../components/StatCard';
import { Skeleton } from '../../components/Skeleton';
import { useI18n } from '../../lib/i18n';
import { BackupPanel } from '../../components/BackupPanel';
import { SourceBars, StreakCalendar, TrendChart, type DayActivity, type TrendPoint } from './charts';

const CALENDAR_DAYS = 119; // 17 weeks

function localDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Build a Monday-aligned window of the last N days ending today. */
function calendarWindow(sessionDates: string[]): DayActivity[] {
  const counts = new Map<string, number>();
  for (const iso of sessionDates) {
    const key = localDay(new Date(iso));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const start = new Date(end);
  start.setDate(start.getDate() - (CALENDAR_DAYS - 1));
  // Align start back to Monday so columns are full weeks.
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const days: DayActivity[] = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const key = localDay(d);
    days.push({ date: key, count: counts.get(key) ?? 0 });
  }
  return days;
}

/** Consecutive days (ending today or yesterday) with at least one session. */
function streakFromDates(isoDates: string[]): number {
  const days = new Set(isoDates.map((d) => localDay(new Date(d))));
  let streak = 0;
  const cursor = new Date();
  if (!days.has(localDay(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(localDay(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function DashboardPage() {
  const { t } = useI18n();
  const { data } = useApiQuery(async () => {
    const [sessions, cards] = await Promise.all([fetchSessions(), fetchCards()]);
    return { sessions, cards };
  }, []);

  if (!data) return <Skeleton rows={5} label="Loading dashboard" />;

  const { sessions, cards } = data;
  const finished = sessions.filter((s) => s.endedAt);
  const typing = finished
    .filter((s) => s.type === 'typing')
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const streak = streakFromDates(sessions.map((s) => s.startedAt));
  const avgWpm = typing.length
    ? Math.round(typing.reduce((sum, s) => sum + (s.metrics.wpm ?? 0), 0) / typing.length)
    : 0;
  // Speaking and writing sessions have no correctness score, so they are excluded.
  const scored = finished.filter((s) => typeof s.metrics.accuracy === 'number');
  const avgAcc = scored.length
    ? Math.round(scored.reduce((sum, s) => sum + (s.metrics.accuracy ?? 0), 0) / scored.length)
    : 0;
  const now = Date.now();
  const dueCount = cards.filter((c) => new Date(c.srs.due).getTime() <= now).length;

  const wpmTrend: TrendPoint[] = typing.slice(-20).map((s) => ({
    label: localDay(new Date(s.startedAt)).slice(5),
    value: s.metrics.wpm ?? 0,
  }));
  const accTrend: TrendPoint[] = typing.slice(-20).map((s) => ({
    label: localDay(new Date(s.startedAt)).slice(5),
    value: s.metrics.accuracy ?? 0,
  }));

  const weakest = [...cards]
    .filter((c) => c.srs.lapses > 0)
    .sort((a, b) => b.srs.lapses - a.srs.lapses)
    .slice(0, 8);

  const sourceRows = [
    { label: 'Academic Word List', value: cards.filter((c) => c.source === 'awl').length, color: '#34d399' },
    { label: 'CS & Technical Terms', value: cards.filter((c) => c.source === 'cs-term').length, color: '#38bdf8' },
    { label: 'IELTS Core Vocabulary', value: cards.filter((c) => c.source === 'ielts').length, color: '#fb923c' },
    { label: 'Business Core Vocabulary', value: cards.filter((c) => c.source === 'business').length, color: '#f87171' },
    { label: 'My Wordbook', value: cards.filter((c) => c.source === 'manual').length, color: '#fbbf24' },
    { label: 'Paper Terms', value: cards.filter((c) => c.source === 'paper').length, color: '#a78bfa' },
    { label: 'Lecture', value: cards.filter((c) => c.source === 'lecture').length, color: '#f472b6' },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">{t('Dashboard')}</h1>
        <p className="mt-1 text-sm text-zinc-400">{t('Your practice at a glance.')}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label={t('Streak')} value={`${streak}d`} hint={t('days in a row')} />
        <StatCard label={t('Avg WPM')} value={avgWpm} hint={`${typing.length} drill sessions`} />
        <StatCard label={t('Avg accuracy')} value={`${avgAcc}%`} hint={`${scored.length} ${t('scored sessions')}`} />
        <StatCard label={t('Due now')} value={dueCount} hint={`${cards.length} cards total`} />
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold text-zinc-200">{t('Practice calendar')}</h2>
          <span className="text-xs text-zinc-500">last {CALENDAR_DAYS} days · hover for details</span>
        </div>
        <div className="mt-4">
          <StreakCalendar days={calendarWindow(sessions.map((s) => s.startedAt))} />
        </div>
        <div className="mt-3 flex items-center justify-end gap-1.5 text-[10px] text-zinc-500">
          {t('less')}
          {['#27272a', '#064e3b', '#059669', '#34d399'].map((c) => (
            <span key={c} className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: c }} />
          ))}
          {t('more')}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <h2 className="text-sm font-semibold text-zinc-200">{t('WPM trend')}</h2>
          <div className="mt-3">
            <TrendChart points={wpmTrend} color="#34d399" />
          </div>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <h2 className="text-sm font-semibold text-zinc-200">{t('Accuracy trend')}</h2>
          <div className="mt-3">
            <TrendChart points={accTrend} color="#38bdf8" unit="%" />
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <h2 className="text-sm font-semibold text-zinc-200">{t('Cards by source')}</h2>
          <div className="mt-4">
            <SourceBars rows={sourceRows.map((r) => ({ ...r, label: t(r.label) }))} />
          </div>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <h2 className="text-sm font-semibold text-zinc-200">{t('Weakest terms')}</h2>
          {weakest.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-500">{t('No lapses recorded yet — nice.')}</p>
          ) : (
            <ul className="mt-3 space-y-1.5">
              {weakest.map((c) => (
                <li key={c.id} className="flex items-center justify-between text-sm">
                  <span className="font-mono text-zinc-200">{c.surface}</span>
                  <span className="font-mono text-xs text-rose-400">
                    {c.srs.lapses} lapse{c.srs.lapses > 1 ? 's' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
        <h2 className="text-sm font-semibold text-zinc-200">{t('Recent sessions')}</h2>
        {finished.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">{t('Finish a drill or review to see history here.')}</p>
        ) : (
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-zinc-500">
                <th className="pb-2">{t('Date')}</th>
                <th className="pb-2">{t('Type')}</th>
                <th className="pb-2">{t('Words')}</th>
                <th className="pb-2">{t('Correct')}</th>
                <th className="pb-2">{t('WPM')}</th>
                <th className="pb-2">{t('Accuracy')}</th>
              </tr>
            </thead>
            <tbody>
              {[...finished]
                .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
                .slice(0, 8)
                .map((s) => (
                  <tr key={s.id} className="border-t border-zinc-800/60 font-mono text-zinc-300">
                    <td className="py-2">{new Date(s.startedAt).toLocaleString()}</td>
                    <td>{s.type}</td>
                    <td>{s.metrics.seen}</td>
                    <td>{s.metrics.correct}</td>
                    <td>{s.metrics.wpm ?? '—'}</td>
                    <td>{s.metrics.accuracy != null ? `${s.metrics.accuracy}%` : '—'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </div>

      <BackupPanel />
    </div>
  );
}
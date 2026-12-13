'use client';

import { useEffect, useState } from 'react';
import { useReview } from './useReview';
import { pronounce } from '../../lib/pronounce';
import { getSettings, saveSettings } from '../../db/settings';
import type { Rating } from '../../lib/srs';
import { StatCard } from '../../components/StatCard';
import { Skeleton } from '../../components/Skeleton';
import { useI18n, Bi } from '../../lib/i18n';

const RATINGS: { rating: Rating; key: string; label: string; cls: string }[] = [
  { rating: 'again', key: '1', label: 'Again', cls: 'border-rose-500/50 text-rose-300 hover:bg-rose-500/10' },
  { rating: 'hard', key: '2', label: 'Hard', cls: 'border-amber-500/50 text-amber-300 hover:bg-amber-500/10' },
  { rating: 'good', key: '3', label: 'Good', cls: 'border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/10' },
  { rating: 'easy', key: '4', label: 'Easy', cls: 'border-sky-500/50 text-sky-300 hover:bg-sky-500/10' },
];

export function ReviewPage() {
  const { t } = useI18n();
  const review = useReview();
  const [limit, setLimit] = useState<number | null>(null);
  const [newLimit, setNewLimit] = useState<number | null>(null);

  useEffect(() => {
    void getSettings().then((s) => {
      setLimit(s.dailyReviewLimit);
      setNewLimit(s.dailyNewLimit);
    });
  }, []);

  // Hotkeys: Enter/Space reveal, 1-4 rate, R replay audio.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (review.loading || review.finished) return;
      // Alt+R replays anywhere, even while the daily-limit input is focused.
      if (e.altKey && e.code === 'KeyR') {
        e.preventDefault();
        if (review.card) pronounce(review.card.surface, review.card.audioUrl);
        return;
      }
      // Never hijack keys while a form field is focused.
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        if (!review.revealed) {
          e.preventDefault();
          review.reveal();
        }
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        if (review.card) pronounce(review.card.surface, review.card.audioUrl);
        return;
      }
      if (review.revealed) {
        const hit = RATINGS.find((r) => r.key === e.key);
        if (hit) {
          e.preventDefault();
          void review.rate(hit.rating);
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [review]);

  async function applyLimit(value: number) {
    const saved = await saveSettings({ dailyReviewLimit: value });
    setLimit(saved.dailyReviewLimit);
    await review.reload();
  }

  async function applyNewLimit(value: number) {
    const saved = await saveSettings({ dailyNewLimit: value });
    setNewLimit(saved.dailyNewLimit);
    await review.reload();
  }

  if (review.error) {
    return (
      <div className="space-y-6">
        <Header limit={limit} newLimit={newLimit} onLimit={applyLimit} onNewLimit={applyNewLimit} />
        <div className="rounded-2xl border border-rose-500/30 bg-zinc-900/60 p-10 text-center">
          <h2 className="text-xl font-semibold text-rose-300">{t('Could not load the review queue')}</h2>
          <p className="mt-2 text-sm text-zinc-400">{review.error}</p>
          <button
            onClick={() => void review.reload()}
            className="mt-6 rounded-lg bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            {t('Try again')}
          </button>
        </div>
      </div>
    );
  }

  if (review.loading || !review.queue) {
    return <Skeleton rows={3} label="Building today's review queue" />;
  }

  const q = review.queue;

  // Daily cap reached or nothing left to review.
  if (review.finished && review.results.length === 0) {
    return (
      <div className="space-y-6">
        <Header limit={limit} newLimit={newLimit} onLimit={applyLimit} onNewLimit={applyNewLimit} />
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-10 text-center">
          {q.remaining === 0 ? (
            <>
              <h2 className="text-xl font-semibold text-emerald-300">{t('Daily limit reached')}</h2>
              <p className="mt-2 text-sm text-zinc-400">
                Due cards reviewed: {q.reviewedToday} / {q.dailyLimit} · new cards started: {q.newToday} / {q.newLimit}.
                {q.dueWaiting > 0 ? ` ${q.dueWaiting} due cards will wait until tomorrow.` : ''}
              </p>
            </>
          ) : (
            <>
              <h2 className="text-xl font-semibold text-emerald-300">{t('All caught up')}</h2>
              <p className="mt-2 text-sm text-zinc-400">{t('No cards are due right now. Come back later.')}</p>
            </>
          )}
        </div>
      </div>
    );
  }

  // Session summary.
  if (review.finished) {
    const again = review.results.filter((r) => r.rating === 'again').length;
    const accuracy = Math.round(((review.results.length - again) / review.results.length) * 100);
    return (
      <div className="space-y-6">
        <Header limit={limit} newLimit={newLimit} onLimit={applyLimit} onNewLimit={applyNewLimit} />
        <div className="text-center">
          <h2 className="text-2xl font-semibold">{t('Review complete')}</h2>
          <p className="mt-1 text-sm text-zinc-400">{t('Schedules updated and saved to your database.')}</p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <StatCard label={t('Reviewed')} value={review.results.length} />
          <StatCard label={t('Recall')} value={`${accuracy}%`} />
          <StatCard label={t('Again')} value={again} />
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
          <ul className="grid gap-2 sm:grid-cols-2">
            {review.results.map((r, i) => (
              <li key={i} className="flex items-center justify-between rounded-lg bg-zinc-950/60 px-3 py-2">
                <span className="font-mono text-zinc-100">{r.surface}</span>
                <span
                  className={`font-mono text-xs ${
                    r.rating === 'again'
                      ? 'text-rose-400'
                      : r.rating === 'hard'
                        ? 'text-amber-400'
                        : r.rating === 'good'
                          ? 'text-emerald-400'
                          : 'text-sky-400'
                  }`}
                >
                  {r.rating}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex justify-center">
          <button
            onClick={() => void review.reload()}
            className="rounded-lg bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            {t('Refresh queue')}
          </button>
        </div>
      </div>
    );
  }

  const card = review.card!;
  return (
    <div className="space-y-6">
      <Header limit={limit} newLimit={newLimit} onLimit={applyLimit} onNewLimit={applyNewLimit} />

      <div className="flex items-center justify-between font-mono text-sm text-zinc-400">
        <span>
          {review.index + 1} / {q.cards.length} today
        </span>
        <span>
          {t('Due')} {q.reviewedToday + review.dueDone}/{q.dailyLimit} · {t('New')} {q.newToday + review.newDone}/{q.newLimit}
        </span>
      </div>

      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8">
        <div className="text-center">
          <div className="font-mono text-3xl tracking-wide text-zinc-100">{card.surface}</div>
          {card.phonetic ? <div className="mt-2 font-mono text-sm text-zinc-400">{card.phonetic}</div> : null}
          <button
            onClick={() => pronounce(card.surface, card.audioUrl)}
            className="mt-3 rounded-lg border border-zinc-700 px-4 py-1.5 text-sm text-zinc-200 hover:border-emerald-500/50 hover:text-emerald-300"
          >
            🔊 Play (R)
          </button>
        </div>

        {review.revealed ? (
          <div className="mt-6 space-y-3 text-center">
            {card.translation ? <div className="text-xl text-zinc-100">{card.translation}</div> : null}
            {card.context ? (
              <p className="mx-auto max-w-xl text-sm italic leading-relaxed text-zinc-500">“{card.context}”</p>
            ) : null}
            <div className="pt-2 text-xs text-zinc-500">{t('How well did you recall it?')}</div>
            <div className="flex flex-wrap justify-center gap-3">
              {RATINGS.map((r) => (
                <button
                  key={r.rating}
                  onClick={() => void review.rate(r.rating)}
                  className={`rounded-lg border px-5 py-2.5 text-sm font-semibold ${r.cls}`}
                >
                  {t(r.label)} ({r.key})
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-8 text-center">
            <p className="text-sm text-zinc-500">{t('Recall the meaning, then reveal.')}</p>
            <button
              onClick={review.reveal}
              className="mt-4 rounded-lg bg-emerald-500 px-8 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              {t('Reveal (Enter)')}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-zinc-500">
        <span>
          <kbd className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">Enter</kbd>{' '}
          reveal
        </span>
        <span>
          <kbd className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">1–4</kbd>{' '}
          rate
        </span>
        <span>
          <kbd className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">R</kbd>{' '}
          replay audio
        </span>
      </div>
    </div>
  );
}

function Header({
  limit,
  newLimit,
  onLimit,
  onNewLimit,
}: {
  limit: number | null;
  newLimit: number | null;
  onLimit: (v: number) => void;
  onNewLimit: (v: number) => void;
}) {
  const { t } = useI18n();
  const inputClass =
    'w-20 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-zinc-100 outline-none focus:border-emerald-500/60';
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold">{t('SRS Review')}</h1>
        <p className="mt-1 text-sm text-zinc-400"><Bi en="Due cards and new cards have separate daily caps." /></p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm text-zinc-400">
          {t('Daily limit')}
          <input
            type="number"
            min={1}
            max={500}
            value={limit ?? ''}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 1) void onLimit(v);
            }}
            className={inputClass}
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-zinc-400">
          {t('New cards/day')}
          <input
            type="number"
            min={0}
            max={500}
            value={newLimit ?? ''}
            onChange={(e) => {
              if (e.target.value.trim() === '') return;
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 0) void onNewLimit(v);
            }}
            className={inputClass}
          />
        </label>
      </div>
    </div>
  );
}
'use client';

import { useEffect, useRef } from 'react';
import type { CardSource } from '../../types';
import { useDrill } from './useDrill';
import { CharFeedback } from '../../components/CharFeedback';
import { HotkeyBar } from '../../components/HotkeyBar';
import { StatCard } from '../../components/StatCard';
import { DrillSummary } from './DrillSummary';
import { pronounce, speechAvailable } from '../../lib/pronounce';
import { maskTarget } from '../../lib/typing';
import { useI18n } from '../../lib/i18n';

interface Props {
  deck: CardSource;
  onExit: () => void;
}

export function DrillPage({ deck, onExit }: Props) {
  const { t } = useI18n();
  const drill = useDrill(deck);
  const inputRef = useRef<HTMLInputElement>(null);

  // Keep focus on the typing input throughout the session.
  useEffect(() => {
    if (!drill.loading && !drill.finished) inputRef.current?.focus();
  }, [drill.loading, drill.finished, drill.index, drill.phase]);

  // Global hotkeys: R replays audio, Tab skips, Ctrl+Enter reveals.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (drill.finished || drill.loading) return;
      // Alt+R replays audio anywhere; plain R only when the input is NOT focused,
      // so words starting with "r" can always be typed.
      if (e.altKey && e.code === 'KeyR') {
        e.preventDefault();
        drill.replay();
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        if (document.activeElement !== inputRef.current) {
          e.preventDefault();
          drill.replay();
        }
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        drill.skip();
        return;
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        drill.reveal();
        return;
      }
      // After a reveal the input is gone, so Enter has to be caught on the window.
      // Buttons keep their native Enter behaviour to avoid advancing twice.
      if (e.key === 'Enter' && drill.phase === 'revealed') {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON')) {
          return;
        }
        e.preventDefault();
        drill.submit();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drill]);

  if (drill.loading) {
    return <div className="py-20 text-center text-zinc-400">{t('Loading deck…')}</div>;
  }

  if (drill.error) {
    return (
      <div className="space-y-4 py-16 text-center">
        <h2 className="text-xl font-semibold text-rose-300">{t('Could not load this deck')}</h2>
        <p className="text-sm text-zinc-400">{drill.error}</p>
        <button onClick={onExit} className="rounded-lg bg-zinc-800 px-4 py-2 text-sm hover:bg-zinc-700">
          {t('Back to decks')}
        </button>
      </div>
    );
  }

  if (drill.cards.length === 0) {
    return (
      <div className="space-y-4 py-16 text-center">
        <p className="text-zinc-300">{t('This deck is empty.')}</p>
        <button onClick={onExit} className="rounded-lg bg-zinc-800 px-4 py-2 text-sm hover:bg-zinc-700">
          {t('Back to decks')}
        </button>
      </div>
    );
  }

  if (drill.finished) {
    return (
      <DrillSummary
        stats={drill.finalStats}
        attempts={drill.attempts}
        remaining={drill.deckRemaining}
        total={drill.deckTotal}
        onRestart={drill.restart}
        onExit={onExit}
      />
    );
  }

  const card = drill.card!;
  const revealed = drill.phase === 'revealed';

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <button onClick={onExit} className="text-sm text-zinc-400 hover:text-zinc-200">
          {t('← Decks')}
        </button>
        <div className="font-mono text-sm text-zinc-400">
          {drill.index + 1} / {drill.cards.length}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <StatCard label={t('WPM')} value={drill.stats.wpm} />
        <StatCard label={t('Accuracy')} value={`${drill.stats.accuracy}%`} />
        <StatCard label={t('Correct')} value={`${drill.stats.correct}/${drill.stats.seen}`} />
      </div>

      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8">
        {/* Hint: Chinese meaning + phonetic, never the answer itself. */}
        <div className="text-center">
          <div className="text-2xl font-medium text-zinc-100">{card.translation ?? 'Type the word'}</div>
          {card.phonetic ? <div className="mt-2 font-mono text-sm text-zinc-400">{card.phonetic}</div> : null}
          {card.context ? (
            <p className="mx-auto mt-4 max-w-xl text-sm italic leading-relaxed text-zinc-500">
              “{revealed ? card.context : maskTarget(card.context, card.surface)}”
            </p>
          ) : null}
        </div>

        <div className="mt-8">
          <CharFeedback target={card.surface} typed={drill.typed} revealed={revealed} />
        </div>

        {revealed ? (
          <div className="mt-6 text-center">
            <div className="font-mono text-3xl tracking-wide text-emerald-300">{card.surface}</div>
            <p className="mt-2 text-sm text-zinc-400">{t('Press Enter to continue.')}</p>
          </div>
        ) : (
          <input
            ref={inputRef}
            value={drill.typed}
            onChange={(e) => drill.setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                drill.submit();
              }
            }}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder={t('Type the word, then press Enter')}
            className="mt-6 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-center font-mono text-xl text-zinc-100 outline-none placeholder:text-sm placeholder:font-sans placeholder:text-zinc-600 focus:border-emerald-500/60"
            aria-label="type the word"
          />
        )}

        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            onClick={() => pronounce(card.surface, card.audioUrl)}
            className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-emerald-500/50 hover:text-emerald-300"
          >
            {t('🔊 Play (Alt+R)')}
          </button>
          {!revealed ? (
            <>
              <button
                onClick={drill.reveal}
                className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-amber-500/50 hover:text-amber-300"
              >
                {t('Reveal (Ctrl+Enter)')}
              </button>
              <button
                onClick={drill.skip}
                className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-zinc-500"
              >
                {t('Skip (Tab)')}
              </button>
            </>
          ) : (
            <button
              onClick={drill.submit}
              className="rounded-lg bg-emerald-500 px-6 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              {t('Continue (Enter)')}
            </button>
          )}
        </div>
        {!speechAvailable() && !card.audioUrl ? (
          <p className="mt-3 text-center text-xs text-amber-400">
            Speech synthesis is unavailable in this browser; audio is disabled.
          </p>
        ) : null}
      </div>

      <HotkeyBar />
    </div>
  );
}
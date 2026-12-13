'use client';

import { useApiQuery } from '../../lib/useApiQuery';
import { fetchCards } from '../../db/client';
import { Skeleton } from '../../components/Skeleton';
import { useI18n, Bi } from '../../lib/i18n';
import type { CardSource } from '../../types';

const DECKS: { id: CardSource; title: string; desc: string }[] = [
  { id: 'awl', title: 'Academic Word List', desc: 'High-frequency academic vocabulary for lectures and papers.' },
  { id: 'cs-term', title: 'CS & Technical Terms', desc: 'Core computer science terms you meet in labs and docs.' },
  { id: 'ielts', title: 'IELTS Core Vocabulary', desc: 'High-frequency IELTS words across common exam topics.' },
  { id: 'manual', title: 'My Wordbook', desc: 'Your custom deck: missed words and JSON imports.' },
  { id: 'paper', title: 'Paper Terms', desc: 'Terms you pushed from Reading Lab annotations.' },
];

interface Props {
  onPick: (deck: CardSource) => void;
}

export function DeckPicker({ onPick }: Props) {
  const { t } = useI18n();
  const { data: counts } = useApiQuery(async () => {
    const all = await fetchCards();
    const map: Record<string, number> = {};
    for (const c of all) map[c.source] = (map[c.source] ?? 0) + 1;
    return map;
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('Daily Drill')}</h1>
        <p className="mt-1 text-sm text-zinc-400">
          <Bi en="Pick a deck, type each word from its hint, and build your academic vocabulary." />
        </p>
      </div>
      {counts === undefined ? (
        <Skeleton rows={2} label="Loading decks" />
      ) : (
      <div className="grid gap-4 sm:grid-cols-3">
        {DECKS.map((deck) => {
          const count = counts?.[deck.id] ?? 0;
          const disabled = count === 0;
          return (
            <button
              key={deck.id}
              disabled={disabled}
              onClick={() => onPick(deck.id)}
              className={`rounded-xl border p-5 text-left transition-colors ${
                disabled
                  ? 'cursor-not-allowed border-zinc-800 bg-zinc-900/40 opacity-60'
                  : 'border-zinc-800 bg-zinc-900/60 hover:border-emerald-500/50 hover:bg-zinc-900'
              }`}
            >
              <div className="text-base font-semibold text-zinc-100">{t(deck.title)}</div>
              <div className="mt-1 text-xs leading-relaxed text-zinc-400"><Bi en={deck.desc} /></div>
              <div className="mt-4 font-mono text-sm text-emerald-300">
                {count} {count === 1 ? 'card' : 'cards'}
              </div>
              {disabled ? (
                <div className="mt-1 text-xs text-zinc-500">{t('Import or miss some words first.')}</div>
              ) : null}
            </button>
          );
        })}
      </div>
      )}
    </div>
  );
}
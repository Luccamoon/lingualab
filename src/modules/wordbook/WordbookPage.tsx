'use client';

import { useState } from 'react';
import { useApiQuery } from '../../lib/useApiQuery';
import { addManualCard, deleteCard, exportWordbook, importWordbook, cardsByDeck } from '../../db/cards';
import { pronounce } from '../../lib/pronounce';
import { Skeleton } from '../../components/Skeleton';
import { EmptyState } from '../../components/EmptyState';
import { toast } from '../../components/Toast';
import { useI18n, Bi } from '../../lib/i18n';
import type { WordbookEntry } from '../../types';

export function WordbookPage() {
  const { t } = useI18n();
  const { data: cards, refresh } = useApiQuery(() => cardsByDeck('manual'), []);
  const [surface, setSurface] = useState('');
  const [translation, setTranslation] = useState('');
  const [phonetic, setPhonetic] = useState('');
  const [context, setContext] = useState('');
  const [message, setMessage] = useState('');

  async function handleAdd() {
    if (!surface.trim()) return;
    try {
      await addManualCard({
        surface,
        translation: translation || undefined,
        phonetic: phonetic || undefined,
        context: context || undefined,
      });
      setSurface('');
      setTranslation('');
      setPhonetic('');
      setContext('');
      setMessage('Card added.');
      refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to add card.');
    }
  }

  async function handleImport(file: File) {
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!Array.isArray(parsed)) throw new Error('Expected a JSON array of entries.');
      const added = await importWordbook(parsed as WordbookEntry[]);
      setMessage(`Imported ${added} new ${added === 1 ? 'card' : 'cards'} (duplicates skipped).`);
      refresh();
    } catch (err) {
      setMessage(`Import failed: ${err instanceof Error ? err.message : 'invalid JSON'}`);
    }
  }

  async function handleExport() {
    const entries = await exportWordbook();
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lingualab-wordbook.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t('My Wordbook')}</h1>
          <p className="mt-1 text-sm text-zinc-400">
            <Bi en="Missed drill words land here automatically. Add, import or export your custom deck." />
          </p>
        </div>
        <div className="flex gap-2">
          <label className="cursor-pointer rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-emerald-500/50">
            {t('Import JSON')}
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
          <button
            onClick={() => void handleExport()}
            className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-emerald-500/50"
          >
            {t('Export JSON')}
          </button>
        </div>
      </div>

      {message ? <div className="rounded-lg bg-zinc-900 px-4 py-2 text-sm text-emerald-300">{message}</div> : null}

      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
        <h2 className="text-sm font-semibold text-zinc-200">{t('Add a word')}</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <input
            value={surface}
            onChange={(e) => setSurface(e.target.value)}
            placeholder={t('Word / term *')}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-emerald-500/60"
          />
          <input
            value={translation}
            onChange={(e) => setTranslation(e.target.value)}
            placeholder={t('Chinese meaning')}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-emerald-500/60"
          />
          <input
            value={phonetic}
            onChange={(e) => setPhonetic(e.target.value)}
            placeholder="Phonetic, e.g. /ˈælɡərɪðəm/"
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-emerald-500/60"
          />
          <input
            value={context}
            onChange={(e) => setContext(e.target.value)}
            placeholder={t('Example sentence')}
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-emerald-500/60"
          />
        </div>
        <button
          onClick={() => void handleAdd()}
          disabled={!surface.trim()}
          className="mt-3 rounded-lg bg-emerald-500 px-5 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t('Add card')}
        </button>
      </div>

      <div className="space-y-2">
        {cards === undefined ? (
          <Skeleton rows={4} label="Loading wordbook" />
        ) : cards.length === 0 ? (
          <EmptyState
            title={t('Your wordbook is empty')}
            hint={t('Miss a word in Daily Drill or Dictation and it lands here automatically — or add one above.')}
          />
        ) : (
          (cards ?? []).map((c) => (
            <div
              key={c.id}
              className="flex items-center gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3"
            >
              <button
                onClick={() => pronounce(c.surface, c.audioUrl)}
                className="text-zinc-400 hover:text-emerald-300"
                aria-label={`play ${c.surface}`}
              >
                🔊
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-mono text-lg text-zinc-100">{c.surface}</span>
                  {c.phonetic ? <span className="font-mono text-xs text-zinc-500">{c.phonetic}</span> : null}
                  {c.translation ? <span className="text-sm text-zinc-300">{c.translation}</span> : null}
                </div>
                {c.context ? <div className="mt-0.5 truncate text-xs italic text-zinc-500">{c.context}</div> : null}
              </div>
              <div className="text-right font-mono text-xs text-zinc-500">
                <div>{t('lapses')} {c.srs.lapses}</div>
                <div>{t('due')} {new Date(c.srs.due).toLocaleDateString()}</div>
              </div>
              <button
                onClick={() => void deleteCard(c.id).then(refresh)}
                className="text-zinc-600 hover:text-rose-400"
                aria-label={`delete ${c.surface}`}
              >
                ✕
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
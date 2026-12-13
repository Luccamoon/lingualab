'use client';

import { useEffect, useState } from 'react';
import { normalizeAnnotation, termKey, termToCard, type ReadingAnnotation } from '../../lib/reading';
import { createCard, fetchCards, localDayHeader, notifyUnauthorized } from '../../db/client';
import { pronounce } from '../../lib/pronounce';
import { toast } from '../../components/Toast';
import { EmptyState } from '../../components/EmptyState';
import { useI18n, Bi } from '../../lib/i18n';

type PushState = 'idle' | 'pushed' | 'exists';

export function ReadingPage() {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [annotation, setAnnotation] = useState<ReadingAnnotation | null>(null);
  const [pushed, setPushed] = useState<Record<string, PushState>>({});
  const [pushing, setPushing] = useState(false);

  async function annotate() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setAnnotation(null);
    setPushed({});
    try {
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localDayHeader() },
        body: JSON.stringify({ action: 'reading-annotate', text }),
      });
      notifyUnauthorized(res);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Annotation failed.');
      setAnnotation(normalizeAnnotation(body));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Annotation failed.');
    } finally {
      setBusy(false);
    }
  }

  // Ctrl+Enter annotates from anywhere on the page.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void annotate();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, busy]);

  async function pushTerms(all: boolean) {
    if (!annotation || pushing) return;
    const targets = all ? annotation.terms : annotation.terms.filter((t) => !pushed[termKey(t.word)]);
    if (targets.length === 0) return;
    setPushing(true);
    try {
      const existing = await fetchCards();
      const known = new Set(existing.map((c) => c.surface.toLowerCase()));
      const next: Record<string, PushState> = { ...pushed };
      let added = 0;
      let skipped = 0;
      for (const term of targets) {
        const key = termKey(term.word);
        if (known.has(key)) {
          next[key] = 'exists';
          skipped += 1;
          continue;
        }
        try {
          await createCard(termToCard(term));
          known.add(key);
          next[key] = 'pushed';
          added += 1;
        } catch (err) {
          toast(`Failed to save "${term.word}": ${err instanceof Error ? err.message : 'unknown error'}`);
        }
      }
      setPushed(next);
      toast(`Pushed ${added} term${added === 1 ? '' : 's'} to SRS${skipped ? ` (${skipped} already in decks)` : ''}.`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load existing cards.');
    } finally {
      setPushing(false);
    }
  }

  const pendingCount = annotation
    ? annotation.terms.filter((t) => !pushed[termKey(t.word)]).length
    : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('Reading Lab')}</h1>
        <p className="mt-1 text-sm text-zinc-400">
          <Bi en="Paste a paper excerpt → annotated terms and hard sentences → push terms into SRS." />
        </p>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
        <label htmlFor="excerpt" className="text-sm font-semibold text-zinc-200">
          {t('Paper excerpt')}
        </label>
        <textarea
          id="excerpt"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={7}
          placeholder={t('Paste one or two paragraphs from a CS paper…')}
          className="mt-3 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-emerald-500/60"
        />
        <div className="mt-3 flex items-center justify-between">
          <span className="text-xs text-zinc-500">{t('Ctrl+Enter to annotate')}</span>
          <button
            onClick={() => void annotate()}
            disabled={busy || !text.trim()}
            className="rounded-lg bg-emerald-500 px-6 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? t('Annotating…') : t('Annotate')}
          </button>
        </div>
      </div>

      {busy ? (
        <div role="status" aria-label="Annotating excerpt" className="space-y-3 py-2">
          <span className="sr-only">Annotating…</span>
          {[0, 1, 2].map((i) => (
            <div key={i} aria-hidden="true" className="h-16 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/60" style={{ animationDelay: `${i * 120}ms` }} />
          ))}
        </div>
      ) : null}

      {annotation && !busy ? (
        <div className="space-y-6">
          {annotation.summary_en || annotation.summary_zh ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
              <h2 className="text-sm font-semibold text-zinc-200">{t('Summary')}</h2>
              {annotation.summary_en ? <p className="mt-2 text-sm leading-relaxed text-zinc-300">{annotation.summary_en}</p> : null}
              {annotation.summary_zh ? <p className="mt-2 text-sm leading-relaxed text-zinc-400">{annotation.summary_zh}</p> : null}
            </div>
          ) : null}

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-zinc-200">{t('Terms')} ({annotation.terms.length})</h2>
              <button
                onClick={() => void pushTerms(true)}
                disabled={pushing || pendingCount === 0}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {pushing ? t('Pushing…') : `${t('Push all to SRS')} (${pendingCount})`}
              </button>
            </div>
            {annotation.terms.length === 0 ? (
              <p className="mt-3 text-sm text-zinc-500">No terms were annotated for this excerpt.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {annotation.terms.map((term) => {
                  const state = pushed[termKey(term.word)] ?? 'idle';
                  return (
                    <li key={term.word} className="rounded-lg bg-zinc-950/60 p-4">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <button
                          onClick={() => pronounce(term.word)}
                          aria-label={`Play pronunciation of ${term.word}`}
                          className="text-zinc-400 hover:text-emerald-300"
                        >
                          🔊
                        </button>
                        <span className="font-mono text-lg text-zinc-100">{term.word}</span>
                        {term.ipa ? <span className="font-mono text-xs text-zinc-500">{term.ipa}</span> : null}
                        <span className="text-sm text-zinc-300">{term.gloss_en}</span>
                        <span className="ml-auto">
                          {state === 'pushed' ? (
                            <span className="text-xs font-semibold text-emerald-300">{t('✓ In SRS')}</span>
                          ) : state === 'exists' ? (
                            <span className="text-xs text-zinc-500">{t('Already in decks')}</span>
                          ) : (
                            <PushOneButton term={term} pushing={pushing} onDone={(key, s) => setPushed((p) => ({ ...p, [key]: s }))} />
                          )}
                        </span>
                      </div>
                      {term.why_it_matters ? (
                        <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">{term.why_it_matters}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <h2 className="text-sm font-semibold text-zinc-200">{t('Hard sentences')} ({annotation.hard_sentences.length})</h2>
            {annotation.hard_sentences.length === 0 ? (
              <p className="mt-3 text-sm text-zinc-500">{t('No hard sentences flagged.')}</p>
            ) : (
              <ul className="mt-4 space-y-4">
                {annotation.hard_sentences.map((s, i) => (
                  <li key={i} className="rounded-lg bg-zinc-950/60 p-4">
                    <blockquote className="border-l-2 border-emerald-500/50 pl-3 text-sm italic leading-relaxed text-zinc-200">
                      “{s.quote}”
                    </blockquote>
                    {s.parse ? <p className="mt-2 text-xs leading-relaxed text-zinc-400"><span className="font-semibold text-zinc-300">{t('Parse: ')}</span>{s.parse}</p> : null}
                    {s.plain_english ? <p className="mt-1 text-xs leading-relaxed text-zinc-400"><span className="font-semibold text-zinc-300">{t('Plain English: ')}</span>{s.plain_english}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}

      {!annotation && !busy ? (
        <EmptyState
          title={t('Nothing annotated yet')}
          hint={t('Paste an excerpt above and press Annotate. Terms can be pushed into your SRS deck with one click.')}
        />
      ) : null}
    </div>
  );
}

/** Per-term push button with its own in-flight state. */
function PushOneButton({
  term,
  pushing,
  onDone,
}: {
  term: ReadingAnnotation['terms'][number];
  pushing: boolean;
  onDone: (key: string, state: PushState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const key = termKey(term.word);

  async function push() {
    if (busy || pushing) return;
    setBusy(true);
    try {
      const existing = await fetchCards();
      if (existing.some((c) => c.surface.toLowerCase() === key)) {
        onDone(key, 'exists');
        return;
      }
      await createCard(termToCard(term));
      onDone(key, 'pushed');
      toast(`"${term.word}" added to SRS.`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to push term.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={() => void push()}
      disabled={busy || pushing}
      className="rounded-lg border border-zinc-700 px-3 py-1 text-xs text-zinc-200 hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-40"
    >
      {busy ? '…' : '+ SRS'}
    </button>
  );
}
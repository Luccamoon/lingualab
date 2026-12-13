'use client';

import { useEffect, useState } from 'react';
import {
  categoryCounts,
  highlightOriginal,
  normalizeCoaching,
  type ChangeCategory,
  type CoachingResult,
} from '../../lib/writing';
import { startSession, recordAttempt, endSession } from '../../db/sessions';
import { localDayHeader, notifyUnauthorized } from '../../db/client';
import { toast } from '../../components/Toast';
import { EmptyState } from '../../components/EmptyState';
import { useI18n, Bi } from '../../lib/i18n';

const CATEGORY_STYLE: Record<ChangeCategory, string> = {
  grammar: 'border-rose-500/50 text-rose-300',
  tone: 'border-sky-500/50 text-sky-300',
  collocation: 'border-amber-500/50 text-amber-300',
  clarity: 'border-emerald-500/50 text-emerald-300',
};

export function WritingPage() {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CoachingResult | null>(null);
  const [original, setOriginal] = useState('');

  async function coach() {
    const paragraph = text.trim();
    if (!paragraph || busy) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localDayHeader() },
        body: JSON.stringify({ action: 'writing-coach', text: paragraph }),
      });
      notifyUnauthorized(res);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Coaching failed.');
      const coaching = normalizeCoaching(body);
      if (!coaching.corrected) throw new Error('The model returned no corrected paragraph.');
      setOriginal(paragraph);
      setResult(coaching);

      // Record the coaching run as a writing session for the dashboard.
      try {
        const session = await startSession('writing');
        await recordAttempt(session.id, {
          cardId: 'writing-run',
          surface: paragraph.slice(0, 120),
          typed: coaching.corrected.slice(0, 120),
          correct: true,
          revealed: false,
          skipped: false,
          charAccuracy: 1,
          targetLen: paragraph.length,
          elapsedMs: 1,
        });
        await endSession(session.id);
      } catch {
        // session logging is best-effort; coaching result still shown
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Coaching failed.');
    } finally {
      setBusy(false);
    }
  }

  // Ctrl+Enter coaches from anywhere on the page.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void coach();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, busy]);

  async function copyCorrected() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.corrected);
      toast('Corrected paragraph copied.', 'info');
    } catch {
      toast('Clipboard unavailable — select and copy manually.');
    }
  }

  const counts = result ? categoryCounts(result.changes) : null;
  const segments = result ? highlightOriginal(original, result.changes) : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('Writing Coach')}</h1>
        <p className="mt-1 text-sm text-zinc-400">
          <Bi en="Rewrite an assignment paragraph: grammar, academic tone, collocations — meaning preserved, every change explained." />
        </p>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
        <label htmlFor="paragraph" className="text-sm font-semibold text-zinc-200">
          {t('Your paragraph')}
        </label>
        <textarea
          id="paragraph"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={7}
          placeholder={t('Paste a paragraph from your assignment…')}
          className="mt-3 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-emerald-500/60"
        />
        <div className="mt-3 flex items-center justify-between">
          <span className="text-xs text-zinc-500">{t('Ctrl+Enter to coach · no new claims or citations will be added')}</span>
          <button
            onClick={() => void coach()}
            disabled={busy || !text.trim()}
            className="rounded-lg bg-emerald-500 px-6 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? t('Coaching…') : t('Coach my writing')}
          </button>
        </div>
      </div>

      {busy ? (
        <div role="status" aria-label="Coaching paragraph" className="space-y-3 py-2">
          <span className="sr-only">Coaching…</span>
          {[0, 1, 2].map((i) => (
            <div key={i} aria-hidden="true" className="h-16 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/60" style={{ animationDelay: `${i * 120}ms` }} />
          ))}
        </div>
      ) : null}

      {result && !busy ? (
        <div className="space-y-6">
          <div className="rounded-xl border border-emerald-500/30 bg-zinc-900/60 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-emerald-300">{t('Corrected paragraph')}</h2>
              <button
                onClick={() => void copyCorrected()}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-emerald-500/50"
              >
                {t('Copy')}
              </button>
            </div>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">{result.corrected}</p>
          </div>

          {counts && result.changes.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {(Object.keys(counts) as ChangeCategory[])
                .filter((c) => counts[c] > 0)
                .map((c) => (
                  <span key={c} className={`rounded-full border px-3 py-1 text-xs font-semibold ${CATEGORY_STYLE[c]}`}>
                    {t(c)} × {counts[c]}
                  </span>
                ))}
            </div>
          ) : null}

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <h2 className="text-sm font-semibold text-zinc-200">{t('Your original (changed spans highlighted)')}</h2>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">
              {segments.map((s, i) =>
                s.changeIndex === null ? (
                  <span key={i}>{s.text}</span>
                ) : (
                  <mark
                    key={i}
                    title={result.changes[s.changeIndex].reason}
                    className="rounded bg-amber-500/20 px-0.5 text-amber-200"
                  >
                    {s.text}
                  </mark>
                ),
              )}
            </p>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
            <h2 className="text-sm font-semibold text-zinc-200">{t('Changes')} ({result.changes.length})</h2>
            {result.changes.length === 0 ? (
              <p className="mt-3 text-sm text-emerald-300">{t('No changes needed — your paragraph is already solid.')}</p>
            ) : (
              <ol className="mt-4 space-y-3">
                {result.changes.map((c, i) => (
                  <li key={i} className="rounded-lg bg-zinc-950/60 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${CATEGORY_STYLE[c.category]}`}>
                        {t(c.category)}
                      </span>
                      <span className="font-mono text-sm text-rose-300 line-through">{c.before}</span>
                      <span aria-hidden="true" className="text-zinc-500">→</span>
                      <span className="font-mono text-sm text-emerald-300">{c.after}</span>
                    </div>
                    {c.reason ? <p className="mt-2 text-xs leading-relaxed text-zinc-400">{c.reason}</p> : null}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      ) : null}

      {!result && !busy ? (
        <EmptyState
          title={t('Nothing coached yet')}
          hint={t('Paste a paragraph above. You get a corrected version plus a before/after explanation for every change.')}
        />
      ) : null}
    </div>
  );
}
'use client';

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../lib/i18n';

const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'Global',
    keys: [
      ['?', 'toggle this help'],
      ['Esc', 'close overlays'],
    ],
  },
  {
    title: 'Daily Drill',
    keys: [
      ['Enter', 'submit word / continue'],
      ['Ctrl+Enter', 'reveal answer'],
      ['Tab', 'skip word'],
      ['Alt+R', 'replay pronunciation anytime'],
      ['R', 'replay pronunciation (input not focused)'],
    ],
  },
  {
    title: 'Dictation',
    keys: [
      ['Ctrl+Enter', 'check sentence / next'],
      ['Alt+R', 'replay segment anytime'],
      ['R', 'replay segment (input not focused)'],
    ],
  },
  {
    title: 'Reading Lab',
    keys: [['Ctrl+Enter', 'annotate excerpt']],
  },
  {
    title: 'Speaking Tutor',
    keys: [
      ['Enter', 'send your turn'],
      ['Shift+Enter', 'new line'],
    ],
  },
  {
    title: 'Writing Coach',
    keys: [['Ctrl+Enter', 'coach paragraph']],
  },
  {
    title: 'SRS Review',
    keys: [
      ['Enter / Space', 'reveal card'],
      ['1 / 2 / 3 / 4', 'rate: again / hard / good / easy'],
      ['R', 'replay pronunciation'],
    ],
  },
];

export function ShortcutHelp() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (e.key === '?' && !typing) {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Keyboard shortcuts help"
        className="fixed bottom-4 left-4 z-40 flex h-9 w-9 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 font-mono text-sm text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300 lg:left-[17rem]"
      >
        ?
      </button>
      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-900 p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-zinc-100">{t('Keyboard shortcuts')}</h2>
              <button
                ref={closeRef}
                onClick={() => setOpen(false)}
                aria-label="Close shortcuts help"
                className="rounded-lg px-2 py-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                ✕
              </button>
            </div>
            <div className="mt-4 space-y-5">
              {GROUPS.map((g) => (
                <section key={g.title}>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">{t(g.title)}</h3>
                  <ul className="mt-2 space-y-1.5">
                    {g.keys.map(([key, desc]) => (
                      <li key={key} className="flex items-center justify-between gap-4 text-sm">
                        <kbd className="rounded border border-zinc-600 bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-200">
                          {key}
                        </kbd>
                        <span className="text-right text-zinc-300">{t(desc)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
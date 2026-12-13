'use client';

import type { ReactNode } from 'react';
import { useI18n, ZH } from '../lib/i18n';

export type TabId = 'drill' | 'dictation' | 'reading' | 'speaking' | 'writing' | 'review' | 'wordbook' | 'dashboard';

const TABS: { id: TabId; label: string }[] = [
  { id: 'drill', label: 'Daily Drill' },
  { id: 'dictation', label: 'Dictation' },
  { id: 'reading', label: 'Reading Lab' },
  { id: 'speaking', label: 'Speaking' },
  { id: 'writing', label: 'Writing' },
  { id: 'review', label: 'Review' },
  { id: 'wordbook', label: 'Wordbook' },
  { id: 'dashboard', label: 'Dashboard' },
];

interface Props {
  tab: TabId;
  onTab: (tab: TabId) => void;
  children: ReactNode;
  username?: string;
  onLogout?: () => void;
}

export function Layout({ tab, onTab, children, username, onLogout }: Props) {
  const { mode, toggle, t: tr } = useI18n();
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-emerald-500 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-zinc-950"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500 font-bold text-zinc-950">
              L
            </span>
            <span className="text-lg font-semibold tracking-tight">LinguaLab</span>
            <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-[10px] uppercase tracking-wider text-zinc-400">
              M7
            </span>
          </div>
          <nav className="flex gap-1" aria-label="Primary">
            {TABS.map((t) => {
              const zh = ZH[t.label];
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => onTab(t.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm leading-tight transition-colors ${
                    active
                      ? 'bg-zinc-800 text-emerald-300'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  <span className="block">{t.label}</span>
                  {mode === 'bi' && zh ? (
                    <span
                      className={`mt-0.5 block text-[11px] font-normal ${
                        active ? 'text-emerald-300/60' : 'text-zinc-500'
                      }`}
                    >
                      {zh}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
          <button
            onClick={toggle}
            aria-label={mode === 'bi' ? 'Switch to English only' : 'Enable bilingual labels'}
            title={mode === 'bi' ? '切换为纯英文' : '开启中英双语'}
            className="ml-auto rounded-lg border border-zinc-700 px-2.5 py-1 font-mono text-xs text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300"
          >
            {mode === 'bi' ? 'EN+中' : 'EN'}
          </button>
          {username ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-zinc-400" title="Signed in">
                {username}
              </span>
              <button
                onClick={onLogout}
                className="whitespace-nowrap rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300"
              >
                {tr('Sign out')}
              </button>
            </div>
          ) : null}
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-4xl px-4 py-8 outline-none">
        {children}
      </main>
      <footer className="mx-auto max-w-4xl px-4 pb-8 text-center text-xs text-zinc-600">
        {tr('Offline-first · your data stays in your own database')}
      </footer>
    </div>
  );
}
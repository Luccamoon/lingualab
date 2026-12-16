'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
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

/**
 * Eight flat tabs are a wall to scan. Grouping them by what the learner is doing
 * — practise, remember, look back — makes the sidebar readable at a glance and
 * gives the eye three anchors instead of eight.
 */
const GROUPS: { title: string; items: TabId[] }[] = [
  { title: 'Practice', items: ['drill', 'dictation', 'reading', 'speaking', 'writing'] },
  { title: 'Remember', items: ['review', 'wordbook'] },
  { title: 'Progress', items: ['dashboard'] },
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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // The drawer is a modal surface: Escape closes it, the page behind it must not
  // scroll, and focus moves into it so the keyboard is not stranded behind the backdrop.
  useEffect(() => {
    if (!drawerOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrawerOpen(false);
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    closeRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerOpen]);

  // Hand focus back to the button that opened it, so keyboard users keep their place.
  useEffect(() => {
    if (wasOpen.current && !drawerOpen) menuRef.current?.focus();
    wasOpen.current = drawerOpen;
  }, [drawerOpen]);

  function select(next: TabId) {
    onTab(next);
    setDrawerOpen(false);
  }

  function navGroups() {
    return GROUPS.map((group) => (
      <div key={group.title} className="pb-1">
        <div className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
          {tr(group.title)}
        </div>
        <div className="space-y-0.5">
          {group.items.map((id) => {
            const item = TABS.find((t) => t.id === id);
            if (!item) return null;
            const zh = ZH[item.label];
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => select(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative block w-full rounded-lg px-3 py-2 text-left text-sm leading-tight transition-colors ${
                  active
                    ? 'bg-zinc-800/80 text-emerald-300'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
              >
                {/* A rail on the active item, so "where am I" survives a glance at the
                    edge of the screen instead of relying on the fill colour alone. */}
                {active ? (
                  <span className="absolute inset-y-2 left-0 w-0.5 rounded-r bg-emerald-400" aria-hidden="true" />
                ) : null}
                <span className="block">{item.label}</span>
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
        </div>
      </div>
    ));
  }

  function accountControls() {
    return (
      <>
        <button
          onClick={toggle}
          aria-label={mode === 'bi' ? 'Switch to English only' : 'Enable bilingual labels'}
          title={mode === 'bi' ? '切换为纯英文' : '开启中英双语'}
          className="rounded-lg border border-zinc-700 px-2.5 py-1 font-mono text-xs text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300"
        >
          {mode === 'bi' ? 'EN+中' : 'EN'}
        </button>
        {username ? (
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs text-zinc-400" title="Signed in">
              {username}
            </span>
            <button
              onClick={onLogout}
              className="shrink-0 whitespace-nowrap rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300"
            >
              {tr('Sign out')}
            </button>
          </div>
        ) : null}
      </>
    );
  }

  const brand = (
    <div className="flex items-center gap-2">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500 font-bold text-zinc-950">
        L
      </span>
      <span className="text-lg font-semibold tracking-tight">LinguaLab</span>
      <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-[10px] uppercase tracking-wider text-zinc-400">
        M7
      </span>
    </div>
  );

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 lg:pl-60">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-emerald-500 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-zinc-950"
      >
        Skip to content
      </a>

      {/* Desktop: a fixed sidebar. Eight bilingual tabs never fit one row — at 768px
          they overflowed the page by 464px — and a sidebar keeps the content column
          aligned with the navigation instead of two different max-widths. */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:flex lg:w-60 lg:flex-col lg:border-r lg:border-zinc-800 lg:bg-zinc-950">
        <div className="px-5 py-4">{brand}</div>
        <nav className="flex-1 overflow-y-auto px-3 pb-2" aria-label="Primary">
          {navGroups()}
        </nav>
        <div className="space-y-2 border-t border-zinc-800 p-3">{accountControls()}</div>
      </aside>

      {/* Below lg: a top bar with a drawer, because the tabs cannot be reached at all
          when they overflow off-screen. */}
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-zinc-800 bg-zinc-950/90 px-4 py-3 backdrop-blur lg:hidden">
        <button
          ref={menuRef}
          onClick={() => setDrawerOpen(true)}
          aria-expanded={drawerOpen}
          aria-controls="lingualab-drawer"
          aria-label="Open navigation"
          className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300"
        >
          <svg
            className="h-5 w-5"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <path d="M3 5h14M3 10h14M3 15h14" strokeLinecap="round" />
          </svg>
        </button>
        {brand}
      </header>

      {drawerOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div
            className="fixed inset-0 bg-zinc-950/80 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
          />
          <div
            id="lingualab-drawer"
            className="fixed inset-y-0 left-0 z-10 flex w-64 max-w-[80vw] flex-col border-r border-zinc-800 bg-zinc-950"
          >
            <div className="flex items-center justify-between px-5 py-4">
              {brand}
              <button
                ref={closeRef}
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation"
                className="rounded-lg border border-zinc-700 p-1.5 text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300"
              >
                <svg
                  className="h-5 w-5"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 pb-2" aria-label="Primary">
              {navGroups()}
            </nav>
            <div className="space-y-2 border-t border-zinc-800 p-3">{accountControls()}</div>
          </div>
        </div>
      ) : null}

      <main id="main" tabIndex={-1} className="ll-rise mx-auto max-w-4xl px-4 py-8 outline-none sm:px-6">
        {children}
      </main>
      <footer className="mx-auto max-w-4xl px-4 pb-8 text-center text-xs text-zinc-600 sm:px-6">
        {tr('Offline-first · your data stays in your own database')}
      </footer>
    </div>
  );
}

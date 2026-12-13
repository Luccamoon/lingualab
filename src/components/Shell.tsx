'use client';

import { useState } from 'react';
import { Layout, type TabId } from './Layout';
import { ToastHost } from './Toast';
import { ShortcutHelp } from './ShortcutHelp';
import { PwaManager } from './PwaManager';
import { DeckPicker } from '../modules/drill/DeckPicker';
import { DrillPage } from '../modules/drill/DrillPage';
import { WordbookPage } from '../modules/wordbook/WordbookPage';
import { ReviewPage } from '../modules/review/ReviewPage';
import { DictationPage } from '../modules/dictation/DictationPage';
import { ReadingPage } from '../modules/reading/ReadingPage';
import { SpeakingPage } from '../modules/speaking/SpeakingPage';
import { WritingPage } from '../modules/writing/WritingPage';
import { DashboardPage } from '../modules/dashboard/DashboardPage';
import type { CardSource } from '../types';
import { LangProvider } from '../lib/i18n';

export function Shell() {
  const [tab, setTab] = useState<TabId>('drill');
  const [deck, setDeck] = useState<CardSource | null>(null);

  return (
    <LangProvider>
      <ToastHost />
      <ShortcutHelp />
      <PwaManager />
      <Layout
      tab={tab}
      onTab={(t) => {
        setTab(t);
        setDeck(null);
      }}
    >
      {tab === 'drill' ? (
        deck ? (
          <DrillPage deck={deck} onExit={() => setDeck(null)} />
        ) : (
          <DeckPicker onPick={setDeck} />
        )
      ) : tab === 'dictation' ? (
        <DictationPage />
      ) : tab === 'reading' ? (
        <ReadingPage />
      ) : tab === 'speaking' ? (
        <SpeakingPage />
      ) : tab === 'writing' ? (
        <WritingPage />
      ) : tab === 'review' ? (
        <ReviewPage />
      ) : tab === 'wordbook' ? (
        <WordbookPage />
      ) : (
        <DashboardPage />
      )}
      </Layout>
    </LangProvider>
  );
}
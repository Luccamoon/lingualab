'use client';

import { useState } from 'react';
import { Layout, type TabId } from './Layout';
import { AuthGate } from './AuthGate';
import { ToastHost, toast } from './Toast';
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
import { clearLocalData, logoutApi } from '../db/client';

export function Shell() {
  const [tab, setTab] = useState<TabId>('drill');
  const [deck, setDeck] = useState<CardSource | null>(null);

  async function signOut() {
    try {
      await logoutApi();
    } catch {
      toast('Could not sign out. Check your connection and try again.');
      return;
    }
    const cleared = await clearLocalData();
    if (!cleared) {
      toast('Signed out, but cached data could not be cleared on this device.');
      // toast() only reaches its listeners; an immediate reload would wipe the page before React paints it.
      setTimeout(() => window.location.reload(), 4000);
      return;
    }
    window.location.reload();
  }

  return (
    <LangProvider>
      <ToastHost />
      <AuthGate>
        {(user) => (
          <>
            <ShortcutHelp />
            <PwaManager />
            <Layout
              tab={tab}
              onTab={(t) => {
                setTab(t);
                setDeck(null);
              }}
              username={user.username}
              onLogout={() => void signOut()}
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
          </>
        )}
      </AuthGate>
    </LangProvider>
  );
}

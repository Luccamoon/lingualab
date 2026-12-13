'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Attempt, Card, CardSource, Session } from '../../types';
import { cardsByDeck, gradeCard, upsertMissedWord } from '../../db/cards';
import { endSession, recordAttempt, startSession } from '../../db/sessions';
import { aggregate, charAccuracy, isExactMatch } from '../../lib/typing';
import { pronounce } from '../../lib/pronounce';
import { toast } from '../../components/Toast';

/** Words per drill session. A deck is walked in batches of this size. */
export const DRILL_BATCH_SIZE = 20;

export interface DrillState {
  loading: boolean;
  cards: Card[];
  index: number;
  typed: string;
  phase: 'typing' | 'revealed';
  finished: boolean;
  attempts: Attempt[];
  session: Session | null;
  wordStart: number;
  error: string | null;
  /** Words in the whole deck, and how many are still waiting after this batch. */
  deckTotal: number;
  deckRemaining: number;
}

/** Shuffle with Fisher-Yates so deck order varies between runs. */
function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function useDrill(deck: CardSource | null) {
  const [state, setState] = useState<DrillState>({
    loading: true,
    cards: [],
    index: 0,
    typed: '',
    phase: 'typing',
    finished: false,
    attempts: [],
    session: null,
    wordStart: 0,
    error: null,
    deckTotal: 0,
    deckRemaining: 0,
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const committing = useRef(false);
  const advancing = useRef(false);
  // The shuffled deck and how far into it the current batch reaches.
  const deckRef = useRef<{ cards: Card[]; offset: number }>({ cards: [], offset: 0 });

  /**
   * Take the next batch from the shuffled deck. A fresh deck is fetched and
   * shuffled; once the deck is exhausted it is reshuffled and starts over.
   */
  const nextBatch = useCallback(async (fresh: boolean) => {
    let all = deckRef.current.cards;
    let offset = deckRef.current.offset;
    if (fresh || all.length === 0) {
      all = shuffle(await cardsByDeck(deck!));
      offset = 0;
    } else if (offset >= all.length) {
      all = shuffle(all);
      offset = 0;
    }
    const batch = all.slice(offset, offset + DRILL_BATCH_SIZE);
    const nextOffset = offset + batch.length;
    deckRef.current = { cards: all, offset: nextOffset };
    return { batch, total: all.length, remaining: all.length - nextOffset };
  }, [deck]);

  // Load deck + open a session whenever the deck changes.
  useEffect(() => {
    if (!deck) return;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, finished: false }));
    (async () => {
      try {
        const { batch, total, remaining } = await nextBatch(true);
        const session = await startSession('typing');
        if (cancelled) return;
        setState({
          loading: false,
          cards: batch,
          index: 0,
          typed: '',
          phase: 'typing',
          finished: false,
          attempts: [],
          session,
          wordStart: performance.now(),
          error: null,
          deckTotal: total,
          deckRemaining: remaining,
        });
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Failed to load this deck.';
        toast(message);
        setState((s) => ({ ...s, loading: false, error: message }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deck, nextBatch]);

  const card = state.cards[state.index] ?? null;

  const setTyped = useCallback((value: string) => {
    setState((s) => (s.phase === 'typing' ? { ...s, typed: value } : s));
  }, []);

  const replay = useCallback(() => {
    const c = stateRef.current.cards[stateRef.current.index];
    if (c) pronounce(c.surface, c.audioUrl);
  }, []);

  /** Move to the next word, or close the session after the last one. Records nothing. */
  const advance = useCallback(async () => {
    const s = stateRef.current;
    if (!s.session || s.finished || advancing.current) return;
    advancing.current = true;
    try {
      if (s.index + 1 < s.cards.length) {
        setState((prev) => ({
          ...prev,
          index: prev.index + 1,
          typed: '',
          phase: 'typing',
          wordStart: performance.now(),
        }));
        return;
      }
      setState((prev) => ({ ...prev, finished: true }));
      const closed = await endSession(s.session.id).catch((err) => {
        toast(err instanceof Error ? err.message : 'Failed to save session stats.');
        return undefined;
      });
      if (closed) setState((prev) => ({ ...prev, session: closed }));
    } finally {
      advancing.current = false;
    }
  }, []);

  /**
   * Commit the current word: record attempt, grade SRS, push misses to wordbook.
   * 'reveal' stays on the word and shows the answer; the other modes move on.
   */
  const commit = useCallback(async (mode: 'submit' | 'reveal' | 'skip') => {
    const s = stateRef.current;
    const current = s.cards[s.index];
    if (!current || !s.session || s.finished || s.phase !== 'typing' || committing.current) return;
    committing.current = true;
    try {
      const typed = mode === 'skip' ? '' : s.typed;
      const correct = mode === 'submit' && isExactMatch(current.surface, typed);
      const elapsedMs = Math.max(1, performance.now() - s.wordStart);
      const attempt = await recordAttempt(s.session.id, {
        cardId: current.id,
        surface: current.surface,
        typed,
        correct,
        revealed: mode === 'reveal',
        skipped: mode === 'skip',
        charAccuracy: charAccuracy(current.surface, typed),
        targetLen: current.surface.length,
        elapsedMs,
      });
      await gradeCard(current.id, correct);
      if (!correct) {
        await upsertMissedWord({
          surface: current.surface,
          translation: current.translation,
          phonetic: current.phonetic,
          context: current.context,
        });
      }
      const attempts = [...s.attempts, attempt];
      setState((prev) => ({
        ...prev,
        attempts,
        phase: mode === 'reveal' ? 'revealed' : prev.phase,
      }));
      if (mode !== 'reveal') await advance();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save attempt.');
    } finally {
      committing.current = false;
    }
  }, [advance]);

  const submit = useCallback(() => {
    const s = stateRef.current;
    // Enter after a reveal continues without recording a second attempt.
    if (s.phase === 'revealed') {
      void advance();
      return;
    }
    void commit('submit');
  }, [commit, advance]);

  const reveal = useCallback(() => void commit('reveal'), [commit]);
  const skip = useCallback(() => void commit('skip'), [commit]);

  /** Next batch of the same deck (a new session); reshuffles when the deck is used up. */
  const restart = useCallback(async () => {
    if (!deck) return;
    try {
      const { batch, total, remaining } = await nextBatch(false);
      const session = await startSession('typing');
      setState({
        loading: false,
        cards: batch,
        index: 0,
        typed: '',
        phase: 'typing',
        finished: false,
        attempts: [],
        session,
        wordStart: performance.now(),
        error: null,
        deckTotal: total,
        deckRemaining: remaining,
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load this deck.');
    }
  }, [deck, nextBatch]);

  const stats = useMemo(() => aggregate(state.attempts), [state.attempts]);

  // Live WPM including the word currently being typed.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (state.finished || state.loading || !card) return;
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, [state.finished, state.loading, card]);
  void tick;

  const liveStats = useMemo(() => {
    if (!card || state.finished) return stats;
    const elapsed = performance.now() - state.wordStart;
    const partial = {
      correct: false,
      charAccuracy: charAccuracy(card.surface, state.typed),
      targetLen: card.surface.length,
      elapsedMs: elapsed,
    };
    return aggregate([...state.attempts, partial]);
  }, [stats, card, state.typed, state.wordStart, state.finished, tick]);

  // Persist the open session if the user navigates away mid-drill.
  useEffect(() => {
    return () => {
      const s = stateRef.current;
      if (s.session && !s.finished) void endSession(s.session.id);
    };
  }, []);

  return {
    ...state,
    card,
    stats: liveStats,
    finalStats: stats,
    setTyped,
    submit,
    reveal,
    skip,
    replay,
    restart,
  };
}

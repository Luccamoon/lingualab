'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Card, Session } from '../../types';
import { buildReviewQueue, type ReviewQueue } from '../../db/review';
import { rateCard } from '../../db/cards';
import { endSession, recordAttempt, startSession } from '../../db/sessions';
import { isNewCard, type Rating } from '../../lib/srs';
import { toast } from '../../components/Toast';

export interface ReviewState {
  loading: boolean;
  queue: ReviewQueue | null;
  index: number;
  revealed: boolean;
  finished: boolean;
  session: Session | null;
  results: { surface: string; rating: Rating }[];
  wordStart: number;
  error: string | null;
  /** Cards rated in this session, split by whether they were due or new. */
  dueDone: number;
  newDone: number;
}

const EMPTY: ReviewState = {
  loading: true,
  queue: null,
  index: 0,
  revealed: false,
  finished: false,
  session: null,
  results: [],
  wordStart: 0,
  error: null,
  dueDone: 0,
  newDone: 0,
};

export function useReview() {
  const [state, setState] = useState<ReviewState>(EMPTY);
  const stateRef = useRef(state);
  stateRef.current = state;
  const busy = useRef(false);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const queue = await buildReviewQueue();
      if (queue.cards.length === 0) {
        setState({ ...EMPTY, loading: false, queue, finished: true });
        return;
      }
      const session = await startSession('review');
      setState({
        loading: false,
        queue,
        index: 0,
        revealed: false,
        finished: false,
        session,
        results: [],
        wordStart: performance.now(),
        error: null,
        dueDone: 0,
        newDone: 0,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to build the review queue.';
      toast(message);
      setState({ ...EMPTY, loading: false, error: message });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const card: Card | null = state.queue?.cards[state.index] ?? null;

  const reveal = useCallback(() => {
    setState((s) => (s.finished ? s : { ...s, revealed: true }));
  }, []);

  /** Rate the current card, persist schedule + attempt, advance or finish. */
  const rate = useCallback(async (rating: Rating) => {
    const s = stateRef.current;
    const current = s.queue?.cards[s.index];
    if (!current || !s.session || s.finished || !s.revealed || busy.current) return;
    busy.current = true;
    const wasNew = isNewCard(current);
    try {
      await rateCard(current.id, rating);
      const correct = rating !== 'again';
      await recordAttempt(s.session.id, {
        cardId: current.id,
        surface: current.surface,
        typed: rating,
        correct,
        revealed: true,
        skipped: false,
        charAccuracy: correct ? 1 : 0,
        targetLen: current.surface.length,
        elapsedMs: Math.max(1, performance.now() - s.wordStart),
      });
      const results = [...s.results, { surface: current.surface, rating }];
      const isLast = s.index + 1 >= (s.queue?.cards.length ?? 0);
      if (isLast) {
        const closed = await endSession(s.session.id);
        setState((prev) => ({
          ...prev,
          results,
          finished: true,
          session: closed ?? prev.session,
          dueDone: prev.dueDone + (wasNew ? 0 : 1),
          newDone: prev.newDone + (wasNew ? 1 : 0),
        }));
      } else {
        setState((prev) => ({
          ...prev,
          results,
          index: prev.index + 1,
          revealed: false,
          wordStart: performance.now(),
          dueDone: prev.dueDone + (wasNew ? 0 : 1),
          newDone: prev.newDone + (wasNew ? 1 : 0),
        }));
      }
    } catch (err) {
      // Keep the card on screen so the rating can be given again.
      toast(err instanceof Error ? err.message : 'Failed to save your rating.');
    } finally {
      busy.current = false;
    }
  }, []);

  // Close an abandoned session on unmount so stats stay honest.
  useEffect(() => {
    return () => {
      const s = stateRef.current;
      if (s.session && !s.finished) void endSession(s.session.id);
    };
  }, []);

  return { ...state, card, reveal, rate, reload: load };
}
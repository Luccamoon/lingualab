'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Lecture, Session } from '../../types';
import { fetchLecture, fetchLectures } from '../../db/client';
import { startSession, recordAttempt, endSession } from '../../db/sessions';
import { upsertMissedWord } from '../../db/cards';
import { diffWords, missedWords, wordAccuracy, type DiffToken } from '../../lib/diff';
import { toast } from '../../components/Toast';

export interface DictationState {
  loading: boolean;
  lectures: Lecture[];
  lecture: Lecture | null;
  index: number;
  typed: string;
  checked: boolean;
  diff: DiffToken[];
  finished: boolean;
  session: Session | null;
  results: { accuracy: number; missed: number }[];
  error: string | null;
}

export function useDictation() {
  const [state, setState] = useState<DictationState>({
    loading: true,
    lectures: [],
    lecture: null,
    index: 0,
    typed: '',
    checked: false,
    diff: [],
    finished: false,
    session: null,
    results: [],
    error: null,
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const busy = useRef(false);
  const closing = useRef(false);
  const segStart = useRef(0);

  useEffect(() => {
    let cancelled = false;
    fetchLectures()
      .then((lectures) => {
        if (!cancelled) setState((s) => ({ ...s, loading: false, lectures }));
      })
      .catch((err) => {
        if (!cancelled) setState((s) => ({ ...s, loading: false, error: String(err) }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Close a session that is still open (leaving mid-lecture, switching tabs). */
  const closeSession = useCallback(async () => {
    const s = stateRef.current;
    if (!s.session || s.finished || closing.current) return;
    closing.current = true;
    try {
      await endSession(s.session.id);
    } catch {
      // best-effort: the session stays open but nothing else breaks
    } finally {
      closing.current = false;
    }
  }, []);

  useEffect(() => {
    return () => {
      void closeSession();
    };
  }, [closeSession]);

  const selectLecture = useCallback(async (id: string) => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const lecture = await fetchLecture(id);
      const session = await startSession('dictation');
      segStart.current = performance.now();
      setState({
        loading: false,
        lectures: stateRef.current.lectures,
        lecture,
        index: 0,
        typed: '',
        checked: false,
        diff: [],
        finished: false,
        session,
        results: [],
        error: null,
      });
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: String(err) }));
    }
  }, []);

  const segment = state.lecture?.transcript[state.index] ?? null;

  const setTyped = useCallback((value: string) => {
    setState((s) => (s.checked ? s : { ...s, typed: value }));
  }, []);

  /** Check the typed sentence: compute diff, push missed words to wordbook. */
  const check = useCallback(async () => {
    const s = stateRef.current;
    const seg = s.lecture?.transcript[s.index];
    if (!seg || !s.session || s.checked || busy.current) return;
    busy.current = true;
    try {
      const diff = diffWords(seg.text, s.typed);
      const accuracy = wordAccuracy(seg.text, s.typed);
      const missed = missedWords(seg.text, s.typed);
      await recordAttempt(s.session.id, {
        cardId: `${s.lecture!.id}-seg-${s.index}`,
        surface: seg.text,
        typed: s.typed,
        correct: accuracy === 1,
        revealed: false,
        skipped: false,
        charAccuracy: accuracy,
        targetLen: seg.text.length,
        elapsedMs: Math.max(1, performance.now() - segStart.current),
      });
      // Each missed word enters the wordbook with the original sentence as context.
      for (const word of missed) {
        await upsertMissedWord({ surface: word, context: seg.text });
      }
      setState((prev) => ({
        ...prev,
        checked: true,
        diff,
        results: [...prev.results, { accuracy, missed: missed.length }],
      }));
    } catch (err) {
      // Nothing is marked as checked, so the sentence can simply be checked again.
      toast(err instanceof Error ? err.message : 'Failed to save this sentence.');
    } finally {
      busy.current = false;
    }
  }, []);

  const next = useCallback(async () => {
    const s = stateRef.current;
    if (!s.lecture || !s.checked) return;
    const isLast = s.index + 1 >= s.lecture.transcript.length;
    if (isLast) {
      setState((prev) => ({ ...prev, finished: true }));
      const closed = s.session
        ? await endSession(s.session.id).catch((err) => {
            toast(err instanceof Error ? err.message : 'Failed to save session stats.');
            return undefined;
          })
        : undefined;
      if (closed) setState((prev) => ({ ...prev, session: closed }));
    } else {
      segStart.current = performance.now();
      setState((prev) => ({
        ...prev,
        index: prev.index + 1,
        typed: '',
        checked: false,
        diff: [],
      }));
    }
  }, []);

  const backToList = useCallback(() => {
    void closeSession();
    setState((s) => ({
      ...s,
      lecture: null,
      index: 0,
      typed: '',
      checked: false,
      diff: [],
      finished: false,
      session: null,
      results: [],
    }));
  }, [closeSession]);

  const refreshLectures = useCallback(async () => {
    try {
      const lectures = await fetchLectures();
      setState((s) => ({ ...s, lectures }));
    } catch {
      // list refresh is best-effort
    }
  }, []);

  return { ...state, segment, setTyped, check, next, selectLecture, backToList, refreshLectures };
}

// Original FSRS-like scheduler. Maps a simple stability/difficulty model
// onto the Card.srs fields (due / interval / ease / reps / lapses).
// Not derived from Anki or any GPL/AGPL codebase.

import type { Card, SrsState } from '../types';

export type Rating = 'again' | 'hard' | 'good' | 'easy';

const MIN_EASE = 1.3;
const MAX_EASE = 3.2;
const MAX_INTERVAL_DAYS = 365;
const RELEARN_MINUTES = 10;

export function initialSrs(): SrsState {
  return { due: new Date().toISOString(), interval: 0, ease: 2.5, reps: 0, lapses: 0 };
}

/** A brand-new card is due immediately so it enters today's queue. */
export function freshSrs(): SrsState {
  return initialSrs();
}

/** New card = never successfully reviewed and never failed. */
export function isNewCard(card: Card): boolean {
  return card.srs.reps === 0 && card.srs.lapses === 0;
}

function clampEase(ease: number): number {
  return Math.min(MAX_EASE, Math.max(MIN_EASE, ease));
}

function roundEase(ease: number): number {
  return Math.round(ease * 100) / 100;
}

/**
 * Pure scheduling function: returns a new Card with updated srs + lastReview.
 * The input card is never mutated; `now` is injectable for deterministic tests.
 * - again: lapse++, reps reset, relearn in ~10 minutes, ease penalty.
 * - hard:  small interval growth, ease penalty.
 * - good:  interval grows with ease (stability proxy).
 * - easy:  bonus growth, ease bonus.
 */
export function schedule(card: Card, rating: Rating, now: Date = new Date()): Card {
  const prev = card.srs;
  const prevInterval = Math.max(prev.interval, 0);
  let interval: number;
  let ease = prev.ease;
  let reps = prev.reps;
  let lapses = prev.lapses;
  let relearn = false;

  switch (rating) {
    case 'again': {
      lapses += 1;
      reps = 0;
      ease = clampEase(ease - 0.2);
      interval = 0;
      relearn = true;
      break;
    }
    case 'hard': {
      ease = clampEase(ease - 0.15);
      reps += 1;
      interval = prevInterval === 0 ? 1 : Math.max(1, Math.round(prevInterval * 1.2));
      break;
    }
    case 'good': {
      reps += 1;
      interval =
        prevInterval === 0 ? 1 : prevInterval === 1 ? 3 : Math.round(prevInterval * ease);
      break;
    }
    case 'easy': {
      ease = clampEase(ease + 0.15);
      reps += 1;
      interval = prevInterval === 0 ? 3 : Math.round(prevInterval * ease * 1.3);
      break;
    }
  }

  interval = Math.min(interval, MAX_INTERVAL_DAYS);
  // Derived from the capped interval so the stored interval and due date agree.
  const due = relearn
    ? new Date(now.getTime() + RELEARN_MINUTES * 60_000).toISOString()
    : new Date(now.getTime() + interval * 86_400_000).toISOString();
  return {
    ...card,
    srs: { due, interval, ease: roundEase(ease), reps, lapses },
    lastReview: now.toISOString(),
  };
}

export function isDue(card: { srs: SrsState }, now: Date = new Date()): boolean {
  return new Date(card.srs.due).getTime() <= now.getTime();
}
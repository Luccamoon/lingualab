import { describe, expect, it } from 'vitest';
import { freshSrs, isDue, isNewCard, schedule } from '../src/lib/srs';
import type { Card } from '../src/types';

const NOW = new Date('2026-12-10T12:00:00.000Z');

function makeCard(overrides: Partial<Card['srs']> = {}): Card {
  return {
    id: 'card-test',
    surface: 'algorithm',
    source: 'awl',
    srs: { ...freshSrs(), ...overrides },
  };
}

describe('schedule(card, rating)', () => {
  it('is pure: never mutates the input card', () => {
    const card = makeCard();
    const snapshot = JSON.stringify(card);
    schedule(card, 'good', NOW);
    expect(JSON.stringify(card)).toBe(snapshot);
  });

  it('sets lastReview to the injected now', () => {
    const updated = schedule(makeCard(), 'good', NOW);
    expect(updated.lastReview).toBe(NOW.toISOString());
  });

  it('a new card is due immediately and recognized as new', () => {
    const card = makeCard();
    // freshSrs() stamps the real current time, so compare against real now.
    expect(isDue(card)).toBe(true);
    expect(isNewCard(card)).toBe(true);
  });

  it('again: lapses++, reps reset, ease penalty, due in 10 minutes', () => {
    const card = makeCard({ reps: 4, interval: 10, ease: 2.5, lapses: 1 });
    const updated = schedule(card, 'again', NOW);
    expect(updated.srs.lapses).toBe(2);
    expect(updated.srs.reps).toBe(0);
    expect(updated.srs.interval).toBe(0);
    expect(updated.srs.ease).toBe(2.3);
    expect(updated.srs.due).toBe(new Date(NOW.getTime() + 10 * 60_000).toISOString());
    expect(isNewCard(updated)).toBe(false);
  });

  it('hard: first interval 1 day, then 1.2x growth with ease penalty', () => {
    const first = schedule(makeCard(), 'hard', NOW);
    expect(first.srs.interval).toBe(1);
    expect(first.srs.ease).toBe(2.35);
    const second = schedule(first, 'hard', NOW);
    expect(second.srs.interval).toBe(1); // max(1, round(1 * 1.2))
    const third = schedule({ ...second, srs: { ...second.srs, interval: 5 } }, 'hard', NOW);
    expect(third.srs.interval).toBe(6); // round(5 * 1.2)
  });

  it('good: 1 → 3 → ease-scaled growth, due dates match intervals', () => {
    let card = makeCard();
    card = schedule(card, 'good', NOW);
    expect(card.srs.interval).toBe(1);
    expect(card.srs.due).toBe(new Date(NOW.getTime() + 86_400_000).toISOString());
    card = schedule(card, 'good', NOW);
    expect(card.srs.interval).toBe(3);
    card = schedule(card, 'good', NOW);
    expect(card.srs.interval).toBe(8); // round(3 * 2.5)
    expect(card.srs.reps).toBe(3);
  });

  it('easy: larger jump than good and ease bonus', () => {
    const base = makeCard({ interval: 3 });
    const easy = schedule(base, 'easy', NOW);
    const good = schedule(base, 'good', NOW);
    expect(easy.srs.interval).toBeGreaterThan(good.srs.interval);
    expect(easy.srs.ease).toBe(2.65);
  });

  it('ease stays within [1.3, 3.2] under repeated ratings', () => {
    let card = makeCard();
    for (let i = 0; i < 30; i++) card = schedule(card, 'again', NOW);
    expect(card.srs.ease).toBeGreaterThanOrEqual(1.3);
    for (let i = 0; i < 30; i++) card = schedule(card, 'easy', NOW);
    expect(card.srs.ease).toBeLessThanOrEqual(3.2);
  });

  it('interval is capped at 365 days', () => {
    const card = makeCard({ interval: 300, ease: 3.2 });
    const updated = schedule(card, 'easy', NOW);
    expect(updated.srs.interval).toBe(365);
  });

  it('the due date follows the capped interval', () => {
    const card = makeCard({ interval: 300, ease: 3.2 });
    const updated = schedule(card, 'easy', NOW);
    expect(updated.srs.due).toBe(new Date(NOW.getTime() + 365 * 86_400_000).toISOString());
  });
});
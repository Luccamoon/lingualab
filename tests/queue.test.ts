import { describe, expect, it } from 'vitest';
import { isNewCard } from '../src/lib/srs';
import { daySeed, orderNewCards, planQueue, seededRank } from '../src/db/review';
import type { Card } from '../src/types';

function card(id: string, due: string, reps: number, lapses: number): Card {
  return {
    id,
    surface: id,
    source: 'awl',
    srs: { due, interval: 1, ease: 2.5, reps, lapses },
  };
}

/** Mirror of the queue ordering (due first, then new); budgets are covered by planQueue below. */
function orderQueue(all: Card[], nowMs: number, remaining: number, seed: string): Card[] {
  const due = all
    .filter((c) => !isNewCard(c) && new Date(c.srs.due).getTime() <= nowMs)
    .sort((a, b) => a.srs.due.localeCompare(b.srs.due));
  const fresh = orderNewCards(all.filter(isNewCard), seed);
  return [...due, ...fresh].slice(0, remaining);
}

describe('review queue ordering', () => {
  const now = new Date('2026-12-10T12:00:00.000Z').getTime();
  const past = '2026-12-09T12:00:00.000Z';
  const older = '2026-12-08T12:00:00.000Z';
  const future = '2026-12-20T12:00:00.000Z';

  it('puts due cards before new cards, oldest due first', () => {
    const all = [
      card('new-b', past, 0, 0),
      card('due-late', past, 2, 0),
      card('new-a', past, 0, 0),
      card('due-early', older, 3, 1),
      card('not-due', future, 2, 0),
    ];
    const queue = orderQueue(all, now, 10, '2026-12-10');
    expect(queue.slice(0, 2).map((c) => c.id)).toEqual(['due-early', 'due-late']);
    expect(queue.slice(2).map((c) => c.id).sort()).toEqual(['new-a', 'new-b']);
  });

  it('caps the queue at the remaining daily allowance', () => {
    const all = [
      card('due-1', older, 2, 0),
      card('due-2', past, 2, 0),
      card('new-1', past, 0, 0),
    ];
    expect(orderQueue(all, now, 2, '2026-12-10').map((c) => c.id)).toEqual(['due-1', 'due-2']);
    expect(orderQueue(all, now, 0, '2026-12-10')).toEqual([]);
  });

  it('a card with lapses but zero reps is not new', () => {
    expect(isNewCard(card('x', past, 0, 1))).toBe(false);
    expect(isNewCard(card('y', past, 0, 0))).toBe(true);
    expect(isNewCard(card('z', past, 1, 0))).toBe(false);
  });
});

describe('orderNewCards (daily shuffle)', () => {
  const past = '2026-12-09T12:00:00.000Z';
  const pool = Array.from({ length: 60 }, (_, i) => card(`card-${i}`, past, 0, 0));

  it('keeps every card and leaves the input untouched', () => {
    const ordered = orderNewCards(pool, '2026-12-13');
    expect(ordered).toHaveLength(pool.length);
    expect(ordered.map((c) => c.id).sort()).toEqual(pool.map((c) => c.id).sort());
    expect(pool.map((c) => c.id)).toEqual(Array.from({ length: 60 }, (_, i) => `card-${i}`));
  });

  it('gives the same order for the same seed', () => {
    const first = orderNewCards(pool, '2026-12-13').map((c) => c.id);
    expect(orderNewCards(pool, '2026-12-13').map((c) => c.id)).toEqual(first);
  });

  it('reshuffles on another day', () => {
    const today = orderNewCards(pool, '2026-12-13').map((c) => c.id);
    expect(orderNewCards(pool, '2026-12-14').map((c) => c.id)).not.toEqual(today);
  });

  it('does not hand out cards in id order', () => {
    expect(orderNewCards(pool, '2026-12-13').map((c) => c.id)).not.toEqual(pool.map((c) => c.id));
  });

  it('keeps the relative order when reviewed cards leave the pool', () => {
    const ordered = orderNewCards(pool, '2026-12-13').map((c) => c.id);
    const remaining = pool.filter((c) => c.id !== 'card-7' && c.id !== 'card-42');
    const after = orderNewCards(remaining, '2026-12-13').map((c) => c.id);
    expect(after).toEqual(ordered.filter((id) => id !== 'card-7' && id !== 'card-42'));
  });

  it('lets a late-sorting id reach the front on some day', () => {
    // Old ids sort first ("awl-1-approach"); newly added ones sort last.
    const mixed = [
      card('awl-1-approach', past, 0, 0),
      card('awl-abandon', past, 0, 0),
      card('awl-zzz', past, 0, 0),
    ];
    const firsts = new Set(
      ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'].map(
        (seed) => orderNewCards(mixed, seed)[0].id,
      ),
    );
    expect(firsts.size).toBeGreaterThan(1);
  });

  it('daySeed follows the local calendar day', () => {
    expect(daySeed(new Date(2026, 11, 13, 23, 59))).toBe('2026-12-13');
    expect(daySeed(new Date(2026, 11, 14, 0, 1))).toBe('2026-12-14');
  });

  it('seededRank is deterministic and differs per id', () => {
    expect(seededRank('s', 'a')).toBe(seededRank('s', 'a'));
    expect(seededRank('s', 'a')).not.toBe(seededRank('s', 'b'));
  });
});

describe('planQueue (separate due and new budgets)', () => {
  const past = '2026-12-09T12:00:00.000Z';
  const due = [card('due-1', past, 2, 0), card('due-2', past, 2, 0), card('due-3', past, 2, 0)];
  const fresh = [card('new-1', past, 0, 0), card('new-2', past, 0, 0), card('new-3', past, 0, 0)];

  it('gives due cards and new cards their own budget', () => {
    const q = planQueue(due, fresh, 2, 1);
    expect(q.cards.map((c) => c.id)).toEqual(['due-1', 'due-2', 'new-1']);
    expect(q.dueCount).toBe(2);
    expect(q.newCount).toBe(1);
  });

  it('new cards still get in when the due budget is zero', () => {
    expect(planQueue(due, fresh, 0, 2).cards.map((c) => c.id)).toEqual(['new-1', 'new-2']);
  });

  it('a due backlog cannot starve new cards', () => {
    const q = planQueue(due, fresh, 10, 1);
    expect(q.dueCount).toBe(3);
    expect(q.newCount).toBe(1);
  });

  it('a new-card budget of zero introduces nothing', () => {
    expect(planQueue(due, fresh, 5, 0).cards.map((c) => c.id)).toEqual(['due-1', 'due-2', 'due-3']);
  });

  it('negative budgets are treated as zero', () => {
    expect(planQueue(due, fresh, -1, -1).cards).toEqual([]);
  });
});

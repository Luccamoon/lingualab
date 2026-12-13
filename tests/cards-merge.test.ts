import { describe, expect, it } from 'vitest';
import { mergeCards } from '../src/lib/server/cards';
import type { CardRow } from '../src/lib/server/mappers';

const row: CardRow = {
  id: 'awl-analyse',
  surface: 'analyse',
  translation: '分析',
  phonetic: null,
  audioUrl: null,
  context: null,
  source: 'awl',
  due: new Date('2020-01-01T00:00:00.000Z'),
  interval: 0,
  ease: 2.5,
  reps: 0,
  lapses: 0,
  lastReview: null,
  firstReview: null,
};

describe('mergeCards', () => {
  it('treats a card with no progress row as new and due now', () => {
    const now = new Date('2026-12-13T00:00:00.000Z');
    const [card] = mergeCards([row], [], now);
    expect(card.srs.reps).toBe(0);
    expect(card.srs.lapses).toBe(0);
    expect(card.srs.due).toBe(now.toISOString());
    expect(card.firstReview).toBeUndefined();
  });

  it('uses the caller progress when a row exists', () => {
    const [card] = mergeCards([row], [
      {
        cardId: row.id,
        due: new Date('2026-12-20T00:00:00.000Z'),
        interval: 5,
        ease: 2.6,
        reps: 3,
        lapses: 1,
        lastReview: new Date('2026-12-15T00:00:00.000Z'),
        firstReview: new Date('2026-12-01T00:00:00.000Z'),
      },
    ]);
    expect(card.srs.interval).toBe(5);
    expect(card.srs.reps).toBe(3);
    expect(card.firstReview).toBe('2026-12-01T00:00:00.000Z');
  });

  it('keeps the content fields', () => {
    const [card] = mergeCards([row], []);
    expect(card.surface).toBe('analyse');
    expect(card.translation).toBe('分析');
    expect(card.source).toBe('awl');
  });
});

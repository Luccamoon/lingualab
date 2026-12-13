import { describe, expect, it } from 'vitest';
import { diffWords, missedWords, wordAccuracy } from '../src/lib/diff';

describe('diffWords', () => {
  it('marks an exact match as all equal', () => {
    const d = diffWords('the quick brown fox', 'the quick brown fox');
    expect(d.every((t) => t.op === 'equal')).toBe(true);
  });

  it('ignores case and punctuation when matching', () => {
    const d = diffWords('The quick, brown fox!', 'the quick brown fox');
    expect(d.every((t) => t.op === 'equal')).toBe(true);
  });

  it('flags a missing word', () => {
    const d = diffWords('the quick brown fox', 'the quick fox');
    expect(d.some((t) => t.op === 'missing' && t.expected === 'brown')).toBe(true);
  });

  it('flags an extra word', () => {
    const d = diffWords('the quick fox', 'the very quick fox');
    expect(d.some((t) => t.op === 'extra' && t.typed === 'very')).toBe(true);
  });
});

describe('wordAccuracy', () => {
  it('is 1 for a perfect match', () => {
    expect(wordAccuracy('hello world', 'hello world')).toBe(1);
  });
  it('is 0.5 when half the words match', () => {
    expect(wordAccuracy('a b c d', 'a b x y')).toBe(0.5);
  });
});

describe('missedWords', () => {
  it('returns distinct transcript words the user missed', () => {
    const missed = missedWords('the algorithm is efficient', 'the is efficient');
    expect(missed).toContain('algorithm');
  });
  it('returns nothing for a perfect match', () => {
    expect(missedWords('hello world', 'hello world')).toEqual([]);
  });
});
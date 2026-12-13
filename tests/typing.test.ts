import { describe, expect, it } from 'vitest';
import { aggregate, charAccuracy, isExactMatch, judge, maskTarget, wpm } from '../src/lib/typing';

describe('judge', () => {
  it('marks correct, wrong and missing letters', () => {
    const v = judge('cache', 'caze');
    expect(v.map((x) => x.state)).toEqual(['correct', 'correct', 'wrong', 'wrong', 'missing']);
  });

  it('is case-insensitive per letter', () => {
    expect(judge('Cache', 'cACHE').every((v) => v.state === 'correct')).toBe(true);
  });
});

describe('isExactMatch', () => {
  it('ignores case and surrounding whitespace', () => {
    expect(isExactMatch('Algorithm', '  algorithm ')).toBe(true);
    expect(isExactMatch('stack', 'stacks')).toBe(false);
  });
});

describe('charAccuracy', () => {
  it('returns fraction of correct letters', () => {
    expect(charAccuracy('heap', 'heax')).toBe(0.75);
    expect(charAccuracy('heap', '')).toBe(0);
  });
});

describe('wpm', () => {
  it('computes (chars/5) per minute', () => {
    // 25 correct chars in 60s = 5 wpm
    expect(wpm(25, 60_000)).toBe(5);
  });
  it('guards against tiny elapsed times', () => {
    expect(wpm(10, 50)).toBe(0);
  });
});

describe('maskTarget', () => {
  it('hides the word but keeps its length', () => {
    expect(maskTarget('We analyze the time complexity.', 'analyze')).toBe('We _______ the time complexity.');
  });

  it('is case-insensitive and masks inflections', () => {
    expect(maskTarget('The processes are slow.', 'process')).toBe('The _________ are slow.');
  });

  it('masks consonant + y forms', () => {
    expect(maskTarget('He denied the claim.', 'deny')).toBe('He ______ the claim.');
    expect(maskTarget('She identified the bug.', 'identify')).toBe('She __________ the bug.');
  });

  it('masks derived forms of longer words through the stem', () => {
    expect(maskTarget('The compiler optimizes the code.', 'compile')).toBe('The ________ optimizes the code.');
  });

  it('leaves a short word alone when only a longer different word is present', () => {
    expect(maskTarget('The database is slow.', 'data')).toBe('The database is slow.');
  });

  it('keeps the shape of multi-word terms', () => {
    expect(maskTarget('A red-black tree stays balanced.', 'red-black tree')).toBe('A _________ ____ stays balanced.');
  });

  it('leaves sentences without the word unchanged', () => {
    expect(maskTarget('CI runs on every push.', 'continuous integration')).toBe('CI runs on every push.');
  });

  it('does not blank a longer different word when the exact form is present', () => {
    expect(maskTarget('The data is in the database.', 'data')).toBe('The ____ is in the database.');
  });
});

describe('aggregate', () => {
  it('aggregates attempts into live stats', () => {
    const stats = aggregate([
      { correct: true, charAccuracy: 1, targetLen: 5, elapsedMs: 3000 },
      { correct: false, charAccuracy: 0.5, targetLen: 4, elapsedMs: 3000 },
    ]);
    expect(stats.seen).toBe(2);
    expect(stats.correct).toBe(1);
    expect(stats.accuracy).toBe(75);
    expect(stats.wpm).toBeGreaterThan(0);
  });
});
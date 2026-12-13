import { describe, expect, it } from 'vitest';
import { categoryCounts, highlightOriginal, normalizeCoaching } from '../src/lib/writing';

describe('normalizeCoaching', () => {
  it('keeps well-formed changes and the corrected text', () => {
    const r = normalizeCoaching({
      corrected: 'The results demonstrate a clear improvement.',
      changes: [
        { before: 'The results shows', after: 'The results demonstrate', reason: 'subject-verb agreement', category: 'grammar' },
      ],
    });
    expect(r.corrected).toContain('demonstrate');
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0].category).toBe('grammar');
  });

  it('drops malformed changes and defaults unknown categories to clarity', () => {
    const r = normalizeCoaching({
      corrected: 'x',
      changes: [
        { before: 'a' }, // no after
        null,
        { before: 'b', after: 'c', category: 'style' },
        { before: 'd', after: 'e', category: 'tone' },
      ],
    });
    expect(r.changes.map((c) => c.category)).toEqual(['clarity', 'tone']);
  });

  it('tolerates garbage input', () => {
    expect(normalizeCoaching(null)).toEqual({ corrected: '', changes: [] });
  });
});

describe('highlightOriginal', () => {
  const original = 'The results shows a improvement in accuracy.';
  const changes = [
    { before: 'shows', after: 'show', reason: 'agreement', category: 'grammar' as const },
    { before: 'a improvement', after: 'an improvement', reason: 'article', category: 'grammar' as const },
  ];

  it('marks exact before-spans and keeps the rest plain', () => {
    const segs = highlightOriginal(original, changes);
    const highlighted = segs.filter((s) => s.changeIndex !== null).map((s) => s.text);
    expect(highlighted).toEqual(['shows', 'a improvement']);
    expect(segs.map((s) => s.text).join('')).toBe(original);
  });

  it('skips non-verbatim spans instead of guessing', () => {
    const segs = highlightOriginal(original, [
      { before: 'not in text', after: 'x', reason: '', category: 'clarity' },
    ]);
    expect(segs).toEqual([{ text: original, changeIndex: null }]);
  });

  it('skips overlapping spans', () => {
    const segs = highlightOriginal('abcdef', [
      { before: 'abcd', after: 'x', reason: '', category: 'clarity' },
      { before: 'cdef', after: 'y', reason: '', category: 'clarity' },
    ]);
    const highlighted = segs.filter((s) => s.changeIndex !== null);
    expect(highlighted).toHaveLength(1);
    expect(highlighted[0].text).toBe('abcd');
  });
});

describe('categoryCounts', () => {
  it('counts per category', () => {
    const counts = categoryCounts([
      { before: 'a', after: 'b', reason: '', category: 'grammar' },
      { before: 'c', after: 'd', reason: '', category: 'grammar' },
      { before: 'e', after: 'f', reason: '', category: 'tone' },
    ]);
    expect(counts).toEqual({ grammar: 2, tone: 1, collocation: 0, clarity: 0 });
  });
});
import { describe, expect, it } from 'vitest';
import { normalizePhrases, phraseToCard, splitStreamError } from '../src/lib/speaking';

describe('normalizePhrases', () => {
  it('keeps well-formed phrases and caps at five', () => {
    const raw = { phrases: Array.from({ length: 8 }, (_, i) => ({ phrase: `p${i}`, why: `w${i}` })) };
    const out = normalizePhrases(raw);
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({ phrase: 'p0', why: 'w0' });
  });

  it('drops malformed entries and tolerates garbage', () => {
    expect(normalizePhrases({ phrases: [null, { why: 'no phrase' }, { phrase: '  ' }, { phrase: 'ok' }] })).toEqual([
      { phrase: 'ok', why: '' },
    ]);
    expect(normalizePhrases(null)).toEqual([]);
    expect(normalizePhrases({})).toEqual([]);
  });
});

describe('phraseToCard', () => {
  it('creates a fresh manual card with why as context', () => {
    const card = phraseToCard({ phrase: 'Could you elaborate on that?', why: 'asks for detail politely' }, 'card-x');
    expect(card.id).toBe('card-x');
    expect(card.surface).toBe('Could you elaborate on that?');
    expect(card.context).toBe('asks for detail politely');
    expect(card.source).toBe('manual');
    expect(card.srs.reps).toBe(0);
  });
});

describe('splitStreamError', () => {
  it('passes clean text through', () => {
    expect(splitStreamError('Hello there!')).toEqual({ content: 'Hello there!', error: null });
  });

  it('extracts the trailing provider error marker', () => {
    const { content, error } = splitStreamError('Partial reply\n[error: API key missing]');
    expect(content).toBe('Partial reply');
    expect(error).toBe('API key missing');
  });
});
import { describe, expect, it } from 'vitest';
import { seedCardId } from '../src/lib/id';

describe('seedCardId', () => {
  it('depends only on deck and word, never on position', () => {
    // Inserting a word into the middle of a deck JSON must not change any
    // other card's id, otherwise existing cards get re-created as duplicates.
    expect(seedCardId('awl', 'analyze')).toBe('awl-analyze');
    expect(seedCardId('awl', 'Analyze')).toBe('awl-analyze');
    expect(seedCardId('cs-term', 'binary search tree')).toBe('cs-term-binary-search-tree');
  });

  it('trims punctuation at the edges and never returns an empty slug', () => {
    expect(seedCardId('ielts', "(don't) wait!")).toBe("ielts-don-t-wait");
    expect(seedCardId('ielts', '???')).toBe('ielts-entry');
  });

  it('keeps decks apart', () => {
    expect(seedCardId('awl', 'system')).not.toBe(seedCardId('cs-term', 'system'));
  });
});

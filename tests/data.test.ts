import { describe, expect, it } from 'vitest';
import awl from '../src/data/awl.json';
import business from '../src/data/business.json';
import csTerms from '../src/data/cs-terms.json';
import ielts from '../src/data/ielts.json';
import { maskTarget } from '../src/lib/typing';

interface SeedEntry {
  surface: string;
  translation: string;
  phonetic: string;
  context: string;
}

const decks: Array<[string, SeedEntry[]]> = [
  ['awl', awl],
  ['business', business],
  ['cs-terms', csTerms],
  ['ielts', ielts],
];

describe.each(decks)('%s deck', (_name, entries) => {
  it('has complete entries and no duplicate words', () => {
    const incomplete = entries
      .filter(
        (e) =>
          !e.surface?.trim() ||
          !e.translation?.trim() ||
          !e.context?.trim() ||
          !/^\/.+\/$/.test(e.phonetic ?? ''),
      )
      .map((e) => e.surface);

    const seen = new Set<string>();
    const duplicates = entries
      .map((e) => e.surface.toLowerCase())
      .filter((key) => (seen.has(key) ? true : (seen.add(key), false)));

    expect(incomplete).toEqual([]);
    expect(duplicates).toEqual([]);
  });

  it('blanks the target word in every example sentence', () => {
    // A sentence that does not contain the word would show the answer, which
    // turns a recall drill into copying.
    const leaks = entries
      .filter((e) => maskTarget(e.context, e.surface) === e.context)
      .map((e) => e.surface);

    expect(leaks).toEqual([]);
  });
});

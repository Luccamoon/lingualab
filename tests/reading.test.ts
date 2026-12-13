import { describe, expect, it } from 'vitest';
import { normalizeAnnotation, termKey, termToCard } from '../src/lib/reading';

describe('normalizeAnnotation', () => {
  it('keeps well-formed terms and sentences', () => {
    const ann = normalizeAnnotation({
      terms: [{ word: 'ablation', ipa: '/əˈbleɪʃn/', gloss_en: 'removal of a component', why_it_matters: 'common in ML papers' }],
      hard_sentences: [{ quote: 'We posit that...', parse: 'main clause + that-clause', plain_english: 'We assume...' }],
      summary_en: 'A study.',
      summary_zh: '一项研究。',
    });
    expect(ann.terms).toHaveLength(1);
    expect(ann.hard_sentences).toHaveLength(1);
    expect(ann.summary_zh).toBe('一项研究。');
  });

  it('drops entries without word/quote and tolerates garbage', () => {
    const ann = normalizeAnnotation({
      terms: [{ word: '  ' }, { gloss_en: 'no word' }, null, { word: 'ok' }],
      hard_sentences: [{ parse: 'no quote' }],
    });
    expect(ann.terms.map((t) => t.word)).toEqual(['ok']);
    expect(ann.hard_sentences).toHaveLength(0);
    expect(normalizeAnnotation(null).terms).toEqual([]);
  });
});

describe('termToCard', () => {
  it('creates a fresh paper-deck card with gloss as hint', () => {
    const card = termToCard(
      { word: ' Ablation ', ipa: '/əˈbleɪʃn/', gloss_en: 'removal of a component', why_it_matters: 'common in ML papers' },
      'card-fixed',
    );
    expect(card.id).toBe('card-fixed');
    expect(card.surface).toBe('Ablation');
    expect(card.source).toBe('paper');
    expect(card.translation).toBe('removal of a component');
    expect(card.phonetic).toBe('/əˈbleɪʃn/');
    expect(card.context).toBe('common in ML papers');
    expect(card.srs.reps).toBe(0);
    expect(card.srs.lapses).toBe(0);
  });
});

describe('termKey', () => {
  it('normalizes case and whitespace for dedupe', () => {
    expect(termKey(' Ablation ')).toBe(termKey('ablation'));
  });
});
// Reading Lab: annotation payload types (user-defined contract) + pure helpers.
import type { Card } from '../types';
import { freshSrs } from './srs';
import { newId } from './id';

export interface ReadingTerm {
  word: string;
  ipa?: string;
  gloss_en: string;
  why_it_matters?: string;
}

export interface HardSentence {
  quote: string;
  parse?: string;
  plain_english?: string;
}

export interface ReadingAnnotation {
  terms: ReadingTerm[];
  hard_sentences: HardSentence[];
  summary_en?: string;
  summary_zh?: string;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** Sanitize a model reply into the annotation shape; drops malformed entries. */
export function normalizeAnnotation(raw: unknown): ReadingAnnotation {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const terms: ReadingTerm[] = [];
  if (Array.isArray(obj.terms)) {
    for (const t of obj.terms) {
      const item = t as Partial<ReadingTerm>;
      const word = asString(item?.word);
      if (!word) continue;
      terms.push({
        word: word.trim(),
        ipa: asString(item.ipa),
        gloss_en: asString(item.gloss_en) ?? '',
        why_it_matters: asString(item.why_it_matters),
      });
    }
  }
  const hard_sentences: HardSentence[] = [];
  if (Array.isArray(obj.hard_sentences)) {
    for (const s of obj.hard_sentences) {
      const item = s as Partial<HardSentence>;
      const quote = asString(item?.quote);
      if (!quote) continue;
      hard_sentences.push({
        quote,
        parse: asString(item.parse),
        plain_english: asString(item.plain_english),
      });
    }
  }
  return {
    terms,
    hard_sentences,
    summary_en: asString(obj.summary_en),
    summary_zh: asString(obj.summary_zh),
  };
}

/** Map an annotated term to a fresh SRS card in the paper deck. */
export function termToCard(term: ReadingTerm, id: string = newId('card-')): Card {
  return {
    id,
    surface: term.word.trim(),
    translation: term.gloss_en || undefined,
    phonetic: term.ipa,
    context: term.why_it_matters,
    source: 'paper',
    srs: freshSrs(),
  };
}

/** Case-insensitive dedupe key for term surfaces. */
export function termKey(word: string): string {
  return word.trim().toLowerCase();
}
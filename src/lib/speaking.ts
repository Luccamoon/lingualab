// Speaking Tutor: post-session phrase payload (user-defined contract) + helpers.
import type { Card } from '../types';
import { freshSrs } from './srs';
import { newId } from './id';

export interface RoleplayMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface UsefulPhrase {
  phrase: string;
  why: string;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** Sanitize the speaking-extract reply; keeps at most 5 well-formed phrases. */
export function normalizePhrases(raw: unknown): UsefulPhrase[] {
  const obj = (raw ?? {}) as Record<string, unknown>;
  if (!Array.isArray(obj.phrases)) return [];
  const out: UsefulPhrase[] = [];
  for (const p of obj.phrases) {
    const item = p as Partial<UsefulPhrase>;
    const phrase = asString(item?.phrase);
    if (!phrase) continue;
    out.push({ phrase, why: asString(item.why) ?? '' });
    if (out.length === 5) break;
  }
  return out;
}

/** Map a useful phrase to a fresh wordbook card (why -> context). */
export function phraseToCard(p: UsefulPhrase, id: string = newId('card-')): Card {
  return {
    id,
    surface: p.phrase,
    context: p.why || undefined,
    source: 'manual',
    srs: freshSrs(),
  };
}

/** The route appends "[error: ...]" to the stream on provider failure. */
export function splitStreamError(text: string): { content: string; error: string | null } {
  const match = text.match(/\n\[error: ([\s\S]*)\]\s*$/);
  if (!match) return { content: text, error: null };
  return { content: text.slice(0, match.index).trimEnd(), error: match[1] };
}
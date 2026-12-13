// Pure typing-judgement engine. Original implementation, no external code.

export type CharState = 'correct' | 'wrong' | 'missing';

export interface CharVerdict {
  expected: string;
  typed: string | null;
  state: CharState;
}

/** Normalize for tolerant comparison: trim + case-insensitive. */
export function normalizeWord(s: string): string {
  return s.trim().toLowerCase();
}

/**
 * Positional per-letter verdict for the target word.
 * Extra typed characters beyond the target length are ignored here;
 * use isExactMatch for the overall correctness decision.
 */
export function judge(target: string, typed: string): CharVerdict[] {
  const verdicts: CharVerdict[] = [];
  for (let i = 0; i < target.length; i++) {
    const expected = target[i];
    const got = typed[i] ?? null;
    const state: CharState =
      got === null ? 'missing' : got.toLowerCase() === expected.toLowerCase() ? 'correct' : 'wrong';
    verdicts.push({ expected, typed: got, state });
  }
  return verdicts;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Hide the target word inside an example sentence, so a drill is recall rather
 * than copying. The blank keeps the word's length and shape; regular
 * inflections are masked too. Sentences that do not contain the word are
 * returned unchanged.
 */
export function maskTarget(text: string, target: string): string {
  const word = target.trim();
  if (!word) return text;
  const blank = (match: string) => match.replace(/\S/g, '_');
  const patterns = [`\\b${escapeRegExp(word)}(?:s|es|d|ed|ing)?\\b`];
  if (/[^aeiou]y$/i.test(word)) {
    // consonant + y: deny -> denies / denied, identify -> identifies / identified
    patterns.push(`\\b${escapeRegExp(word.slice(0, -1))}(?:y|ies|ied)\\b`);
  }
  if (word.length >= 5) {
    // Longer words: mask anything starting with the stem (analyze -> analyzing,
    // compile -> compiler). Short words are left alone so that e.g. "data"
    // never blanks "database".
    patterns.push(`\\b${escapeRegExp(word.slice(0, -2))}\\w*\\b`);
  }
  for (const source of patterns) {
    const re = new RegExp(source, 'gi');
    if (re.test(text)) return text.replace(re, blank);
  }
  return text;
}

export function isExactMatch(target: string, typed: string): boolean {
  return normalizeWord(target) === normalizeWord(typed);
}

/** Fraction of target characters typed correctly (0-1). */
export function charAccuracy(target: string, typed: string): number {
  if (target.length === 0) return 1;
  const correct = judge(target, typed).filter((v) => v.state === 'correct').length;
  return correct / target.length;
}

/**
 * Gross WPM: (correct characters / 5) per minute.
 * Returns 0 for sub-300ms attempts to avoid absurd spikes.
 */
export function wpm(correctChars: number, elapsedMs: number): number {
  if (elapsedMs < 300 || correctChars <= 0) return 0;
  return (correctChars / 5) / (elapsedMs / 60_000);
}

export interface AttemptLike {
  correct: boolean;
  charAccuracy: number; // fraction 0-1 of the target word
  targetLen: number;
  elapsedMs: number;
}

export interface LiveStats {
  wpm: number;
  accuracy: number; // percent, character level
  seen: number;
  correct: number; // word level
}

/** Aggregate live session stats from committed attempts. */
export function aggregate(attempts: AttemptLike[]): LiveStats {
  const seen = attempts.length;
  const correct = attempts.filter((a) => a.correct).length;
  const totalMs = attempts.reduce((sum, a) => sum + a.elapsedMs, 0);
  const correctChars = attempts.reduce((sum, a) => sum + a.charAccuracy * a.targetLen, 0);
  const charSum = attempts.reduce((sum, a) => sum + a.charAccuracy, 0);
  return {
    wpm: Math.round(wpm(correctChars, totalMs)),
    accuracy: seen === 0 ? 100 : Math.round((charSum / seen) * 100),
    seen,
    correct,
  };
}
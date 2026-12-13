// Word-level diff via LCS alignment. Original implementation.
// Used by the dictation view to highlight typed vs. transcript words.

export type DiffOp = 'equal' | 'missing' | 'extra' | 'wrong';

export interface DiffToken {
  op: DiffOp;
  expected?: string; // transcript word (equal/missing/wrong)
  typed?: string; // user word (equal/extra/wrong)
}

/** Tokenize into words, keeping punctuation attached to its word. */
export function tokenize(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

function norm(w: string): string {
  return w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
}

/**
 * Align typed words against expected words.
 * - equal: matched (case/punctuation-insensitive)
 * - wrong: a substitution (typed word replaces an expected word)
 * - missing: expected word the user omitted
 * - extra: word the user added that is not in the transcript
 */
export function diffWords(expectedText: string, typedText: string): DiffToken[] {
  const expected = tokenize(expectedText);
  const typed = tokenize(typedText);
  const n = expected.length;
  const m = typed.length;

  // LCS table on normalized tokens.
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] =
        norm(expected[i]) === norm(typed[j])
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (norm(expected[i]) === norm(typed[j])) {
      out.push({ op: 'equal', expected: expected[i], typed: typed[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      // expected word dropped; if a typed word is also pending, pair as substitution
      if (j < m && dp[i + 1][j] === dp[i][j + 1] && i + 1 <= n && j + 1 <= m && dp[i + 1][j + 1] === dp[i + 1][j]) {
        out.push({ op: 'wrong', expected: expected[i], typed: typed[j] });
        i++;
        j++;
      } else {
        out.push({ op: 'missing', expected: expected[i] });
        i++;
      }
    } else {
      out.push({ op: 'extra', typed: typed[j] });
      j++;
    }
  }
  while (i < n) out.push({ op: 'missing', expected: expected[i++] });
  while (j < m) out.push({ op: 'extra', typed: typed[j++] });
  return out;
}

/** Word-level accuracy in [0,1]: matched words / expected words. */
export function wordAccuracy(expectedText: string, typedText: string): number {
  const expected = tokenize(expectedText);
  if (expected.length === 0) return 1;
  const matched = diffWords(expectedText, typedText).filter((t) => t.op === 'equal').length;
  return matched / expected.length;
}

/** Distinct transcript words the user got wrong or missed (for the wordbook). */
export function missedWords(expectedText: string, typedText: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const t of diffWords(expectedText, typedText)) {
    if ((t.op === 'missing' || t.op === 'wrong') && t.expected) {
      const clean = t.expected.replace(/[^\p{L}\p{N}'-]/gu, '');
      const key = clean.toLowerCase();
      if (clean.length > 1 && !seen.has(key)) {
        seen.add(key);
        result.push(clean);
      }
    }
  }
  return result;
}
// Writing Coach: coaching payload (user-defined contract) + pure helpers.

export type ChangeCategory = 'grammar' | 'tone' | 'collocation' | 'clarity';

export interface WritingChange {
  before: string;
  after: string;
  reason: string;
  category: ChangeCategory;
}

export interface CoachingResult {
  corrected: string;
  changes: WritingChange[];
}

const CATEGORIES = new Set<ChangeCategory>(['grammar', 'tone', 'collocation', 'clarity']);

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** Sanitize a model reply; drops malformed changes, defaults unknown categories. */
export function normalizeCoaching(raw: unknown): CoachingResult {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const corrected = typeof obj.corrected === 'string' ? obj.corrected : '';
  const changes: WritingChange[] = [];
  if (Array.isArray(obj.changes)) {
    for (const c of obj.changes) {
      const item = c as Partial<WritingChange>;
      const before = asString(item?.before);
      const after = asString(item?.after);
      if (!before || !after) continue;
      const category =
        typeof item.category === 'string' && CATEGORIES.has(item.category as ChangeCategory)
          ? (item.category as ChangeCategory)
          : 'clarity';
      changes.push({ before, after, reason: asString(item.reason) ?? '', category });
    }
  }
  return { corrected, changes };
}

export interface HighlightSegment {
  text: string;
  /** Index into changes[] when this segment is a highlighted "before" span. */
  changeIndex: number | null;
}

/**
 * Split the original paragraph into plain/highlighted segments by locating
 * each change's "before" as an exact substring. Non-verbatim or overlapping
 * spans are skipped (never guessed), so highlights always point at real text.
 */
export function highlightOriginal(original: string, changes: WritingChange[]): HighlightSegment[] {
  const matches: { start: number; end: number; changeIndex: number }[] = [];
  for (let i = 0; i < changes.length; i++) {
    const before = changes[i].before;
    const start = original.indexOf(before);
    if (start === -1) continue;
    matches.push({ start, end: start + before.length, changeIndex: i });
  }
  matches.sort((a, b) => a.start - b.start);

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start < cursor) continue; // overlap with an earlier span — skip
    if (m.start > cursor) segments.push({ text: original.slice(cursor, m.start), changeIndex: null });
    segments.push({ text: original.slice(m.start, m.end), changeIndex: m.changeIndex });
    cursor = m.end;
  }
  if (cursor < original.length) segments.push({ text: original.slice(cursor), changeIndex: null });
  return segments;
}

/** Count changes per category (for the summary chips). */
export function categoryCounts(changes: WritingChange[]): Record<ChangeCategory, number> {
  const counts: Record<ChangeCategory, number> = { grammar: 0, tone: 0, collocation: 0, clarity: 0 };
  for (const c of changes) counts[c.category] += 1;
  return counts;
}
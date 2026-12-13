/** Unique id with a time-sortable prefix. */
export function newId(prefix = ''): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}${Date.now().toString(36)}-${rand}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Stable id for a built-in deck card. It depends only on the deck and the word,
 * never on the entry's position, so inserting words into a deck JSON never
 * re-creates cards that already exist (and never resets their progress).
 */
export function seedCardId(source: string, surface: string): string {
  const slug = surface
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${source}-${slug || 'entry'}`;
}
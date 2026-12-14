import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedCardId } from '../src/lib/id';

const findMany = vi.fn();
const createMany = vi.fn();

vi.mock('../src/lib/server/prisma', () => ({
  prisma: {
    card: {
      findMany: (...args: unknown[]) => findMany(...args),
      createMany: (...args: unknown[]) => createMany(...args),
    },
  },
}));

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

describe('ensureSeeded', () => {
  let ensureSeeded: () => Promise<void>;

  beforeEach(async () => {
    // The seed run is cached per module instance, so every case needs a fresh one.
    vi.resetModules();
    findMany.mockReset();
    createMany.mockReset();
    ({ ensureSeeded } = await import('../src/lib/server/seed'));
  });

  it('inserts content columns only, never scheduling columns', async () => {
    findMany.mockResolvedValue([]);
    createMany.mockResolvedValue({ count: 0 });
    await ensureSeeded();
    expect(createMany).toHaveBeenCalledTimes(1);
    const arg = createMany.mock.calls[0][0] as { data: Record<string, unknown>[] };
    expect(arg.data.length).toBeGreaterThan(0);
    for (const row of arg.data) {
      expect(row).not.toHaveProperty('due');
      expect(row).not.toHaveProperty('interval');
      expect(row).not.toHaveProperty('ease');
      expect(row).not.toHaveProperty('reps');
      expect(row).not.toHaveProperty('lapses');
      expect(row).not.toHaveProperty('lastReview');
    }
  });

  it('reads the card table once per process, not once per request', async () => {
    findMany.mockResolvedValue([]);
    createMany.mockResolvedValue({ count: 0 });
    await ensureSeeded();
    await ensureSeeded();
    await ensureSeeded();
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(createMany).toHaveBeenCalledTimes(1);
  });

  it('shares one run between concurrent callers', async () => {
    findMany.mockResolvedValue([]);
    createMany.mockResolvedValue({ count: 0 });
    await Promise.all([ensureSeeded(), ensureSeeded(), ensureSeeded()]);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('retries after a failed run instead of caching the rejection', async () => {
    findMany.mockRejectedValueOnce(new Error('database is locked'));
    await expect(ensureSeeded()).rejects.toThrow('database is locked');
    findMany.mockResolvedValue([]);
    createMany.mockResolvedValue({ count: 0 });
    await ensureSeeded();
    expect(findMany).toHaveBeenCalledTimes(2);
  });
});

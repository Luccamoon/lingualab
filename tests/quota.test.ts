import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.fn();
const upsert = vi.fn();

vi.mock('../src/lib/server/prisma', () => ({
  prisma: {
    aiUsage: {
      findUnique: (...args: unknown[]) => findUnique(...args),
      upsert: (...args: unknown[]) => upsert(...args),
    },
  },
}));

import {
  AI_DAILY_LIMIT,
  TRANSCRIBE_DAILY_LIMIT,
  consumeQuota,
  evaluateQuota,
  limitFor,
  resolveDay,
} from '../src/lib/server/quota';

beforeEach(() => {
  findUnique.mockReset();
  upsert.mockReset();
  upsert.mockResolvedValue({});
});

describe('limits', () => {
  it('uses the agreed daily caps', () => {
    expect(AI_DAILY_LIMIT).toBe(20);
    expect(TRANSCRIBE_DAILY_LIMIT).toBe(5);
    expect(limitFor('ai')).toBe(20);
    expect(limitFor('transcribe')).toBe(5);
  });
});

describe('resolveDay', () => {
  const now = new Date('2026-12-13T23:30:00.000Z');

  it('trusts a real client day within one day of the server day', () => {
    expect(resolveDay('2026-12-13', now)).toBe('2026-12-13');
    expect(resolveDay('2026-12-14', now)).toBe('2026-12-14');
    expect(resolveDay('2026-12-12', now)).toBe('2026-12-12');
  });

  it('falls back to the UTC day for a missing, malformed, impossible or out-of-range header', () => {
    expect(resolveDay(null, now)).toBe('2026-12-13');
    expect(resolveDay('13/12/2026', now)).toBe('2026-12-13');
    expect(resolveDay('2026-12-13T00:00:00Z', now)).toBe('2026-12-13');
    expect(resolveDay('2026-99-99', now)).toBe('2026-12-13');
    expect(resolveDay('2026-02-30', now)).toBe('2026-12-13');
    expect(resolveDay('2026-12-15', now)).toBe('2026-12-13');
    expect(resolveDay('2026-12-01', now)).toBe('2026-12-13');
  });
});

describe('evaluateQuota', () => {
  it('allows while under the limit and reports what is left', () => {
    expect(evaluateQuota(0, 20)).toEqual({ allowed: true, remaining: 20 });
    expect(evaluateQuota(19, 20)).toEqual({ allowed: true, remaining: 1 });
  });

  it('denies at the limit with nothing left', () => {
    expect(evaluateQuota(20, 20)).toEqual({ allowed: false, remaining: 0 });
    expect(evaluateQuota(25, 20)).toEqual({ allowed: false, remaining: 0 });
  });
});

describe('consumeQuota', () => {
  it('counts the first call of the day', async () => {
    findUnique.mockResolvedValue(null);
    const result = await consumeQuota('u1', 'ai', '2026-12-13');
    expect(result).toEqual({ allowed: true, remaining: 19, limit: 20 });
    expect(upsert).toHaveBeenCalledOnce();
  });

  it('counts a call that is still under the limit', async () => {
    findUnique.mockResolvedValue({ count: 18 });
    expect(await consumeQuota('u1', 'ai', '2026-12-13')).toEqual({ allowed: true, remaining: 1, limit: 20 });
  });

  it('refuses and does not write once the limit is reached', async () => {
    findUnique.mockResolvedValue({ count: 20 });
    expect(await consumeQuota('u1', 'ai', '2026-12-13')).toEqual({ allowed: false, remaining: 0, limit: 20 });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('keys the counter by user, day and kind', async () => {
    findUnique.mockResolvedValue(null);
    await consumeQuota('u2', 'transcribe', '2026-12-14');
    expect(findUnique).toHaveBeenCalledWith({
      where: { userId_day_kind: { userId: 'u2', day: '2026-12-14', kind: 'transcribe' } },
    });
  });
});

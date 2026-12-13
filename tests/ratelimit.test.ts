import { describe, expect, it } from 'vitest';
import { allow } from '../src/lib/server/ratelimit';

describe('rate limiter', () => {
  it('allows up to the limit inside one window', () => {
    const now = 1_000;
    expect(allow('win-a', 2, 60_000, now)).toBe(true);
    expect(allow('win-a', 2, 60_000, now + 1)).toBe(true);
    expect(allow('win-a', 2, 60_000, now + 2)).toBe(false);
  });

  it('resets after the window passes', () => {
    allow('win-b', 1, 60_000, 1_000);
    expect(allow('win-b', 1, 60_000, 61_001)).toBe(true);
  });

  it('keeps keys independent', () => {
    allow('win-c', 1, 60_000, 1_000);
    expect(allow('win-d', 1, 60_000, 1_000)).toBe(true);
  });
});

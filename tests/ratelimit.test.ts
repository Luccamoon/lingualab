import { afterEach, describe, expect, it, vi } from 'vitest';
import { allow, clientIp, pruneExpired } from '../src/lib/server/ratelimit';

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

describe('clientIp', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('ignores a spoofed x-forwarded-for when no proxy is trusted', () => {
    vi.stubEnv('TRUST_PROXY', '');
    const req = { headers: new Headers({ 'x-forwarded-for': '1.2.3.4' }), ip: '10.0.0.1' };
    expect(clientIp(req)).toBe('10.0.0.1');
  });

  it('returns the first forwarded entry once a proxy is trusted', () => {
    vi.stubEnv('TRUST_PROXY', '1');
    const req = {
      headers: new Headers({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' }),
      ip: '10.0.0.1',
    };
    expect(clientIp(req)).toBe('1.2.3.4');
  });

  it("returns 'unknown' when no address is available", () => {
    vi.stubEnv('TRUST_PROXY', '');
    expect(clientIp({ headers: new Headers() })).toBe('unknown');
  });
});

describe('pruneExpired', () => {
  it('removes only the buckets whose window has closed', () => {
    const now = 10_000;
    allow('prune-live', 1, 60_000, now);
    allow('prune-dead-a', 1, 1_000, now);
    allow('prune-dead-b', 1, 1_000, now);

    expect(pruneExpired(now + 500)).toBe(0);
    expect(pruneExpired(now + 1_000)).toBeGreaterThanOrEqual(2);
    // Nothing is left to drop, and the live bucket kept its count.
    expect(pruneExpired(now + 1_000)).toBe(0);
    expect(allow('prune-live', 1, 60_000, now + 1_000)).toBe(false);
  });

  it('sweeps before every new window so attacker-chosen keys cannot pile up', () => {
    const now = 200_000;
    for (let i = 0; i < 50; i += 1) allow(`prune-flood-${i}`, 1, 1_000, now + i);
    // Each flooded key expires one second after it was written. Storing a new one has
    // to sweep them first, which is what keeps the map bounded without a timer.
    expect(allow('prune-after-flood', 1, 1_000, now + 60_000)).toBe(true);
    expect(pruneExpired(now + 60_000)).toBe(0);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { allow, clientIp } from '../src/lib/server/ratelimit';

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

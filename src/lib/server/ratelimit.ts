// Fixed-window limiter held in memory. One process only; counters reset on restart.
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

/**
 * Drop every bucket whose window has already closed, and report how many went.
 * Keys are partly attacker-controlled (`login:user:<anything>`), so without a sweep
 * the map would keep one entry per key for the life of the process.
 */
export function pruneExpired(now: number = Date.now()): number {
  let removed = 0;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export function allow(key: string, limit: number, windowMs: number, now: number = Date.now()): boolean {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    // Sweep before storing the new window: a flood of fresh keys costs one pass over
    // the live buckets instead of unbounded growth. No timer needed.
    pruneExpired(now);
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/**
 * True only when this process is known to sit behind a proxy that overwrites
 * x-forwarded-for (TRUST_PROXY=1). Without that the header is client-controlled,
 * and a spoofed value would give every request a fresh bucket.
 */
function trustProxy(): boolean {
  const v = process.env.TRUST_PROXY?.trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

/** Returned by clientIp when no real client address is available. */
export const UNKNOWN_IP = 'unknown';

/** The caller's address, used as a rate-limit key. */
export function clientIp(req: { headers: Headers; ip?: string }): string {
  if (trustProxy()) {
    const first = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (first) return first;
  }
  // Direct connection: use whatever address the runtime exposes.
  return req.ip?.trim() || UNKNOWN_IP;
}

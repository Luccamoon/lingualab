// Daily AI allowance per user. The rules live here; the counter lives in the AiUsage table.
import { prisma } from './prisma';

export const AI_DAILY_LIMIT = 20;
export const TRANSCRIBE_DAILY_LIMIT = 5;

export type QuotaKind = 'ai' | 'transcribe';

export function limitFor(kind: QuotaKind): number {
  return kind === 'transcribe' ? TRANSCRIBE_DAILY_LIMIT : AI_DAILY_LIMIT;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The client sends its local calendar day so the allowance resets at the user's
 * midnight. A forged or stale header would hand out a fresh allowance, so only a
 * real calendar date within one day of the server's UTC day is accepted; anything
 * else falls back to the server day.
 */
export function resolveDay(header: string | null, now: Date = new Date()): string {
  const serverDay = now.toISOString().slice(0, 10);
  if (!header || !DAY_RE.test(header)) return serverDay;

  const clientMidnight = new Date(`${header}T00:00:00.000Z`);
  if (Number.isNaN(clientMidnight.getTime())) return serverDay;
  // Reject dates JavaScript would silently roll over, e.g. 2026-02-30.
  if (clientMidnight.toISOString().slice(0, 10) !== header) return serverDay;

  const serverMidnight = new Date(`${serverDay}T00:00:00.000Z`);
  if (Math.abs(clientMidnight.getTime() - serverMidnight.getTime()) > DAY_MS) return serverDay;
  return header;
}

export function evaluateQuota(count: number, limit: number): { allowed: boolean; remaining: number } {
  if (count >= limit) return { allowed: false, remaining: 0 };
  return { allowed: true, remaining: limit - count };
}

/**
 * Read-only check: what the caller has left today. Nothing is written, so a call
 * that fails afterwards costs the user nothing.
 */
export async function peekQuota(
  userId: string,
  kind: QuotaKind,
  day: string,
): Promise<{ allowed: boolean; remaining: number; limit: number }> {
  const limit = limitFor(kind);
  const row = await prisma.aiUsage.findUnique({ where: { userId_day_kind: { userId, day, kind } } });
  return { ...evaluateQuota(row?.count ?? 0, limit), limit };
}

/**
 * Record one call that already happened. Never refuses: the work is done, so the
 * counter must move even if a concurrent request took the last slot meanwhile.
 */
export async function chargeQuota(userId: string, kind: QuotaKind, day: string): Promise<void> {
  await prisma.aiUsage.upsert({
    where: { userId_day_kind: { userId, day, kind } },
    update: { count: { increment: 1 } },
    create: { userId, day, kind, count: 1 },
  });
}

/**
 * Charge one call against the user's daily allowance. The count is written
 * before the expensive call runs, so a failing provider cannot be retried for free.
 * Two requests racing for the last slot can both be charged; SQLite serialises
 * the writes and one extra call is acceptable at this scale.
 */
export async function consumeQuota(
  userId: string,
  kind: QuotaKind,
  day: string,
): Promise<{ allowed: boolean; remaining: number; limit: number }> {
  const limit = limitFor(kind);
  const row = await prisma.aiUsage.findUnique({ where: { userId_day_kind: { userId, day, kind } } });
  const count = row?.count ?? 0;
  const decision = evaluateQuota(count, limit);
  if (!decision.allowed) return { ...decision, limit };

  await prisma.aiUsage.upsert({
    where: { userId_day_kind: { userId, day, kind } },
    update: { count: { increment: 1 } },
    create: { userId, day, kind, count: 1 },
  });
  return { allowed: true, remaining: limit - count - 1, limit };
}

// Review queue construction — backed by the Prisma API.
import type { Card } from '../types';
import { isNewCard } from '../lib/srs';
import { getSettings } from './settings';
import { fetchCards, fetchReviewToday } from './client';

export interface ReviewQueue {
  cards: Card[];
  /** Due-card ratings already made today. */
  reviewedToday: number;
  dailyLimit: number;
  /** Cards that got their first grading today, by any activity. */
  newToday: number;
  newLimit: number;
  /** Budget left today across both caps. */
  remaining: number;
  dueWaiting: number;
  newTotal: number;
  /** How today's queue splits into due cards and new cards. */
  dueCount: number;
  newCount: number;
}

/**
 * Pure queue split: due cards and new cards each get their own daily budget,
 * so a backlog of due cards can never starve new cards (and vice versa).
 */
export function planQueue(due: Card[], fresh: Card[], dueBudget: number, newBudget: number) {
  const dueCards = due.slice(0, Math.max(0, dueBudget));
  const newCards = fresh.slice(0, Math.max(0, newBudget));
  return { cards: [...dueCards, ...newCards], dueCount: dueCards.length, newCount: newCards.length };
}

/**
 * Seed for one local day, so the shuffled new-card order stays the same for
 * every reload that day and changes the next day.
 */
export function daySeed(now: Date): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

/** FNV-1a hash of seed + card id: a stable pseudo-random rank, no state needed. */
export function seededRank(seed: string, id: string): number {
  let hash = 2166136261;
  const key = `${seed}|${id}`;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Daily shuffle for new cards. Ordering by id used to hand out new cards in
 * deck order and pushed recently added words behind every older card, so they
 * could wait months for a first review. The rank depends only on the seed and
 * the id, so the order is stable within a day and survives cards leaving the
 * pool as they get their first grading.
 */
export function orderNewCards(cards: Card[], seed: string): Card[] {
  return [...cards].sort(
    (a, b) => seededRank(seed, a.id) - seededRank(seed, b.id) || a.id.localeCompare(b.id),
  );
}

export async function buildReviewQueue(now: Date = new Date()): Promise<ReviewQueue> {
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const [{ dailyReviewLimit, dailyNewLimit }, all, today] = await Promise.all([
    getSettings(),
    fetchCards(),
    fetchReviewToday(dayStart),
  ]);
  const { reviewedToday, newToday } = today;
  const nowMs = now.getTime();
  const dueBudget = Math.max(0, dailyReviewLimit - reviewedToday);
  const newBudget = Math.max(0, dailyNewLimit - newToday);

  const due = all
    .filter((c) => !isNewCard(c) && new Date(c.srs.due).getTime() <= nowMs)
    .sort((a, b) => a.srs.due.localeCompare(b.srs.due));
  const fresh = orderNewCards(all.filter(isNewCard), daySeed(now));

  const { cards, dueCount, newCount } = planQueue(due, fresh, dueBudget, newBudget);
  return {
    cards,
    reviewedToday,
    dailyLimit: dailyReviewLimit,
    newToday,
    newLimit: dailyNewLimit,
    remaining: dueBudget + newBudget,
    dueWaiting: Math.max(0, due.length - dueCount),
    newTotal: fresh.length,
    dueCount,
    newCount,
  };
}

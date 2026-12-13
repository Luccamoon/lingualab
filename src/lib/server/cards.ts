// Card reads and writes scoped to one user: shared deck rows plus the caller's
// own cards, merged with that caller's progress. API shape stays the old Card.
import { prisma } from './prisma';
import { freshSrs, schedule, type Rating } from '../srs';
import { toCard, type CardRow } from './mappers';
import type { Card } from '../../types';

/**
 * A row of the shared Card table. Scheduling moved to UserCard, so the columns
 * of the legacy CardRow are only present when a caller still has them.
 */
export type CardContentRow = Omit<
  CardRow,
  'due' | 'interval' | 'ease' | 'reps' | 'lapses' | 'lastReview' | 'firstReview'
> &
  Partial<CardRow>;

export interface ProgressRow {
  cardId: string;
  due: Date;
  interval: number;
  ease: number;
  reps: number;
  lapses: number;
  lastReview: Date | null;
  firstReview: Date | null;
}

/** One stored UserCard row: the caller's progress on one card. */
export interface UserCardRow extends ProgressRow {
  userId: string;
}

/** Merge content rows with the caller's progress; a card without progress is new. */
export function mergeCards(
  rows: CardContentRow[],
  progress: ProgressRow[],
  now: Date = new Date(),
): Card[] {
  const byCard = new Map(progress.map((p) => [p.cardId, p]));
  return rows.map((row) => {
    const p = byCard.get(row.id);
    if (!p) {
      const srs = freshSrs();
      return toCard({
        ...row,
        due: now,
        interval: srs.interval,
        ease: srs.ease,
        reps: srs.reps,
        lapses: srs.lapses,
        lastReview: null,
        firstReview: null,
      });
    }
    return toCard({
      ...row,
      due: p.due,
      interval: p.interval,
      ease: p.ease,
      reps: p.reps,
      lapses: p.lapses,
      lastReview: p.lastReview,
      firstReview: p.firstReview,
    });
  });
}

export async function listCards(userId: string, source?: string): Promise<Card[]> {
  const [rows, progress] = await Promise.all([
    prisma.card.findMany({
      where: {
        AND: [
          { OR: [{ ownerId: null }, { ownerId: userId }] },
          ...(source ? [{ source }] : []),
        ],
      },
    }),
    prisma.userCard.findMany({ where: { userId } }),
  ]);
  return mergeCards(rows, progress).sort((a, b) => a.srs.due.localeCompare(b.srs.due));
}

/** Upsert one user's progress for one card. */
export async function saveProgress(
  userId: string,
  cardId: string,
  card: Card,
  firstReview?: Date | null,
): Promise<UserCardRow> {
  const srs = {
    due: new Date(card.srs.due),
    interval: card.srs.interval,
    ease: card.srs.ease,
    reps: card.srs.reps,
    lapses: card.srs.lapses,
    lastReview: card.lastReview ? new Date(card.lastReview) : null,
  };
  return prisma.userCard.upsert({
    where: { userId_cardId: { userId, cardId } },
    update: { ...srs, ...(firstReview ? { firstReview } : {}) },
    create: {
      userId,
      cardId,
      ...srs,
      firstReview: firstReview ?? (card.firstReview ? new Date(card.firstReview) : null),
    },
  });
}

/** Grade a card for one user. Returns null when the card is not visible to them. */
export async function gradeUserCard(
  userId: string,
  cardId: string,
  rating: Rating,
): Promise<Card | null> {
  const row = await prisma.card.findFirst({
    where: { id: cardId, OR: [{ ownerId: null }, { ownerId: userId }] },
  });
  if (!row) return null;
  const progress = await prisma.userCard.findUnique({ where: { userId_cardId: { userId, cardId } } });
  const base = mergeCards([row], progress ? [progress] : [])[0];
  const updated = schedule(base, rating);
  // Any first grading marks the card as seen; that is what the daily new-card budget counts.
  const saved = await saveProgress(userId, cardId, updated, progress?.firstReview ?? new Date());
  return mergeCards([row], [saved])[0];
}

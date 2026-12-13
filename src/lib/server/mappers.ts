// Map between Prisma rows (flat columns, Date objects) and the client types
// (nested srs object, ISO strings). Server-only.
import type { Attempt, Card, Lecture, Session, SettingRow } from '../../types';

export interface CardRow {
  id: string;
  surface: string;
  translation: string | null;
  phonetic: string | null;
  audioUrl: string | null;
  context: string | null;
  source: string;
  due: Date;
  interval: number;
  ease: number;
  reps: number;
  lapses: number;
  lastReview: Date | null;
  firstReview?: Date | null;
}

export function toCard(row: CardRow): Card {
  return {
    id: row.id,
    surface: row.surface,
    translation: row.translation ?? undefined,
    phonetic: row.phonetic ?? undefined,
    audioUrl: row.audioUrl ?? undefined,
    context: row.context ?? undefined,
    source: row.source as Card['source'],
    srs: {
      due: row.due.toISOString(),
      interval: row.interval,
      ease: row.ease,
      reps: row.reps,
      lapses: row.lapses,
    },
    lastReview: row.lastReview?.toISOString(),
    firstReview: row.firstReview?.toISOString(),
  };
}

export function fromCard(card: Card) {
  return {
    id: card.id,
    surface: card.surface,
    translation: card.translation ?? null,
    phonetic: card.phonetic ?? null,
    audioUrl: card.audioUrl ?? null,
    context: card.context ?? null,
    source: card.source,
    due: new Date(card.srs.due),
    interval: card.srs.interval,
    ease: card.srs.ease,
    reps: card.srs.reps,
    lapses: card.srs.lapses,
    lastReview: card.lastReview ? new Date(card.lastReview) : null,
    firstReview: card.firstReview ? new Date(card.firstReview) : null,
  };
}

export interface SessionRow {
  id: string;
  type: string;
  startedAt: Date;
  endedAt: Date | null;
  wpm: number | null;
  accuracy: number | null;
  seen: number;
  correct: number;
}

export function toSession(row: SessionRow): Session {
  return {
    id: row.id,
    type: row.type as Session['type'],
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt?.toISOString(),
    metrics: {
      wpm: row.wpm ?? undefined,
      accuracy: row.accuracy ?? undefined,
      seen: row.seen,
      correct: row.correct,
    },
  };
}

export function fromSession(session: Session) {
  return {
    id: session.id,
    type: session.type,
    startedAt: new Date(session.startedAt),
    endedAt: session.endedAt ? new Date(session.endedAt) : null,
    wpm: session.metrics.wpm ?? null,
    accuracy: session.metrics.accuracy ?? null,
    seen: session.metrics.seen,
    correct: session.metrics.correct,
  };
}

export interface AttemptRow {
  id: string;
  sessionId: string;
  cardId: string;
  surface: string;
  typed: string;
  correct: boolean;
  revealed: boolean;
  skipped: boolean;
  charAccuracy: number;
  targetLen: number;
  elapsedMs: number;
  at: Date;
}

export function toAttempt(row: AttemptRow): Attempt {
  return { ...row, at: row.at.toISOString() };
}

export function fromAttempt(attempt: Attempt) {
  return { ...attempt, at: new Date(attempt.at) };
}

export interface LectureRow {
  id: string;
  title: string;
  audioUrl: string | null;
  createdAt: Date;
  segments: { id: string; order: number; start: number; end: number; text: string }[];
}

export function toLecture(row: LectureRow): Lecture {
  return {
    id: row.id,
    title: row.title,
    audioUrl: row.audioUrl ?? undefined,
    transcript: [...row.segments]
      .sort((a, b) => a.order - b.order)
      .map((s) => ({ start: s.start, end: s.end, text: s.text })),
  };
}

export function toSetting(row: { key: string; value: string }): SettingRow {
  let value: unknown = row.value;
  try {
    value = JSON.parse(row.value);
  } catch {
    // keep raw string when not JSON
  }
  return { key: row.key, value };
}
// Core data model for LinguaLab.

export type CardSource = 'awl' | 'business' | 'cs-term' | 'ielts' | 'lecture' | 'paper' | 'manual';
export type DeckId = 'awl' | 'business' | 'cs-term' | 'ielts' | 'manual' | 'paper';
export type SessionType = 'typing' | 'review' | 'dictation' | 'reading' | 'speaking' | 'writing';

export interface SrsState {
  due: string; // ISO timestamp when the card is next due
  interval: number; // days until the next review
  ease: number; // multiplicative ease factor
  reps: number; // successful reviews in a row
  lapses: number; // total failed reviews
}

export interface Card {
  id: string;
  surface: string;
  translation?: string;
  phonetic?: string;
  audioUrl?: string;
  context?: string; // example sentence / lecture line
  source: CardSource;
  srs: SrsState;
  lastReview?: string;
  /** When the card was graded for the first time (any activity). Never-seen cards have none. */
  firstReview?: string;
}

export interface SessionMetrics {
  wpm?: number;
  accuracy?: number; // percent, 0-100
  seen: number;
  correct: number;
}

export interface Session {
  id: string;
  type: SessionType;
  startedAt: string;
  endedAt?: string;
  metrics: SessionMetrics;
}

export interface Lecture {
  id: string;
  title: string;
  audioUrl?: string;
  transcript: { start: number; end: number; text: string }[];
}

/** One typing attempt, recorded for every submission. */
export interface Attempt {
  id: string;
  sessionId: string;
  cardId: string;
  surface: string;
  typed: string;
  correct: boolean;
  revealed: boolean;
  skipped: boolean;
  charAccuracy: number; // fraction 0-1
  targetLen: number;
  elapsedMs: number;
  at: string;
}

export interface SettingRow {
  key: string;
  value: unknown;
}

/** Shape accepted by the wordbook JSON import. */
export interface WordbookEntry {
  surface: string;
  translation?: string;
  phonetic?: string;
  context?: string;
}
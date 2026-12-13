// Card data access — now backed by the Prisma API (see db/client.ts).
import type { Card, CardSource, WordbookEntry } from '../types';
import { freshSrs, type Rating } from '../lib/srs';
import { newId } from '../lib/id';
import {
  fetchCards,
  createCard,
  removeCard,
  gradeCardApi,
  missedWordApi,
  importWordbookApi,
} from './client';

export function deckSource(deck: CardSource): Card['source'] {
  return deck;
}

export async function cardsByDeck(deck: CardSource): Promise<Card[]> {
  return fetchCards(deckSource(deck));
}

export async function upsertMissedWord(entry: {
  surface: string;
  translation?: string;
  phonetic?: string;
  context?: string;
}): Promise<Card> {
  return missedWordApi(entry);
}

export async function rateCard(cardId: string, rating: Rating): Promise<Card | undefined> {
  return gradeCardApi(cardId, rating);
}

export async function gradeCard(cardId: string, correct: boolean): Promise<void> {
  await gradeCardApi(cardId, correct ? 'good' : 'again');
}

export async function addManualCard(entry: WordbookEntry): Promise<Card> {
  const card: Card = {
    id: newId('card-'),
    surface: entry.surface.trim(),
    translation: entry.translation,
    phonetic: entry.phonetic,
    context: entry.context,
    source: 'manual',
    srs: freshSrs(),
  };
  return createCard(card);
}

export async function deleteCard(id: string): Promise<void> {
  await removeCard(id);
}

export async function importWordbook(entries: WordbookEntry[]): Promise<number> {
  return importWordbookApi(entries);
}

export async function exportWordbook(): Promise<WordbookEntry[]> {
  const cards = await cardsByDeck('manual');
  return cards.map((c) => ({
    surface: c.surface,
    translation: c.translation,
    phonetic: c.phonetic,
    context: c.context,
  }));
}
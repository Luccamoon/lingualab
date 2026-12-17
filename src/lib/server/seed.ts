import { prisma } from './prisma';
import { seedCardId } from '../id';
import awl from '../../data/awl.json';
import business from '../../data/business.json';
import csTerms from '../../data/cs-terms.json';
import ielts from '../../data/ielts.json';

interface SeedEntry {
  surface: string;
  translation: string;
  phonetic: string;
  context: string;
}

const SEED_SOURCES = new Set(['awl', 'business', 'cs-term', 'ielts']);

function rows(entries: SeedEntry[], source: string) {
  // Content columns only: scheduling lives in UserCard now, and passing the dropped
  // columns to createMany throws at runtime on any install that is missing a word.
  return entries.map((e) => ({
    id: seedCardId(source, e.surface),
    surface: e.surface,
    translation: e.translation,
    phonetic: e.phonetic,
    context: e.context,
    source,
  }));
}

async function runSeed(): Promise<void> {
  const all = [
    ...rows(awl as SeedEntry[], 'awl'),
    ...rows(business as SeedEntry[], 'business'),
    ...rows(csTerms as SeedEntry[], 'cs-term'),
    ...rows(ielts as SeedEntry[], 'ielts'),
  ];
  // A word listed twice in one deck would share an id; keep the first.
  const unique = new Map<string, (typeof all)[number]>();
  for (const row of all) if (!unique.has(row.id)) unique.set(row.id, row);

  const existing = await prisma.card.findMany({ select: { id: true, source: true, surface: true } });
  const haveIds = new Set(existing.map((c) => c.id));
  // Installs seeded before ids stopped depending on position (`awl-12-analyse`)
  // are matched by deck + word, so the id change never duplicates a card or
  // resets its review progress.
  const haveWords = new Set(
    existing
      .filter((c) => SEED_SOURCES.has(c.source))
      .map((c) => `${c.source}:${c.surface.toLowerCase()}`),
  );
  const missing = [...unique.values()].filter(
    (r) => !haveIds.has(r.id) && !haveWords.has(`${r.source}:${r.surface.toLowerCase()}`),
  );
  if (missing.length > 0) {
    await prisma.card.createMany({ data: missing });
  }
}

let seedRun: Promise<void> | null = null;

/**
 * Seed built-in decks incrementally: insert only entries that are missing, so
 * deck expansions reach existing installs without touching any existing card
 * or its review progress.
 *
 * The successful run is cached for the life of the process. Every card listing
 * used to re-read the whole Card table just to find nothing missing, and one
 * page boot fires several of those at once. Concurrent callers share one run,
 * which also keeps simultaneous first-boot requests from inserting the same ids
 * twice, and a failed run is dropped so the next request retries it.
 */
export function ensureSeeded(): Promise<void> {
  seedRun ??= runSeed().catch((err: unknown) => {
    seedRun = null;
    throw err;
  });
  return seedRun;
}

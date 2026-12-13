import { prisma } from './prisma';
import { freshSrs } from '../srs';
import { seedCardId } from '../id';
import awl from '../../data/awl.json';
import csTerms from '../../data/cs-terms.json';
import ielts from '../../data/ielts.json';

interface SeedEntry {
  surface: string;
  translation: string;
  phonetic: string;
  context: string;
}

const SEED_SOURCES = new Set(['awl', 'cs-term', 'ielts']);

function rows(entries: SeedEntry[], source: string) {
  const now = new Date();
  const { interval, ease } = freshSrs();
  return entries.map((e) => ({
    id: seedCardId(source, e.surface),
    surface: e.surface,
    translation: e.translation,
    phonetic: e.phonetic,
    context: e.context,
    source,
    due: now,
    interval,
    ease,
    reps: 0,
    lapses: 0,
    lastReview: null,
  }));
}

async function runSeed(): Promise<void> {
  const all = [
    ...rows(awl as SeedEntry[], 'awl'),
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
  await prisma.setting.upsert({
    where: { key: 'seeded-v1' },
    update: {},
    create: { key: 'seeded-v1', value: 'true' },
  });
}

let inFlight: Promise<void> | null = null;

/**
 * Seed built-in decks incrementally: insert only entries that are missing, so
 * deck expansions reach existing installs without touching any existing card
 * or its review progress. Concurrent callers share one run, which keeps
 * simultaneous first-boot requests from inserting the same ids twice.
 */
export function ensureSeeded(): Promise<void> {
  inFlight ??= runSeed().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

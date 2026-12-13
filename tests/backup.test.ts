import { describe, expect, it } from 'vitest';
import { validateBackup, type Backup } from '../src/db/backup';

function validBackup(): Backup {
  return {
    app: 'lingualab',
    version: 2,
    exportedAt: '2026-12-10T12:00:00.000Z',
    cards: [
      {
        id: 'card-1',
        surface: 'cache',
        source: 'cs-term',
        srs: { due: '2026-12-11T12:00:00.000Z', interval: 1, ease: 2.5, reps: 1, lapses: 0 },
      },
    ],
    progress: [
      {
        cardId: 'card-1',
        srs: { due: '2026-12-11T12:00:00.000Z', interval: 1, ease: 2.5, reps: 1, lapses: 0 },
      },
    ],
    sessions: [],
    attempts: [],
    lectures: [],
    settings: [{ key: 'seeded-v1', value: true }],
  };
}

describe('validateBackup', () => {
  it('accepts a well-formed backup', () => {
    expect(validateBackup(validBackup()).cards).toHaveLength(1);
  });

  it('rejects non-objects and foreign files', () => {
    expect(() => validateBackup(null)).toThrow();
    expect(() => validateBackup({ app: 'other', version: 2 })).toThrow(/LinguaLab/);
  });

  it('rejects unsupported versions', () => {
    expect(() => validateBackup({ ...validBackup(), version: 1 })).toThrow(/version/);
  });

  it('rejects missing tables', () => {
    const b = validBackup() as Partial<Backup>;
    delete b.attempts;
    expect(() => validateBackup(b)).toThrow(/attempts/);
  });

  it('rejects cards with invalid srs fields', () => {
    const b = validBackup();
    b.cards[0].srs.ease = 'high' as unknown as number;
    expect(() => validateBackup(b)).toThrow(/invalid card/);
  });

  it('rejects progress entries with invalid srs fields', () => {
    const b = validBackup();
    b.progress[0].srs.ease = 'high' as unknown as number;
    expect(() => validateBackup(b)).toThrow(/invalid progress/);
  });
});

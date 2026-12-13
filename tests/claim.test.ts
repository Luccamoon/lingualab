import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';

const mocks = vi.hoisted(() => {
  const table = () => ({ updateMany: vi.fn(), count: vi.fn() });
  const userFindUnique = vi.fn();
  const userDeleteMany = vi.fn();
  const tx = {
    user: {
      findUnique: (...args: unknown[]) => userFindUnique(...args),
      deleteMany: (...args: unknown[]) => userDeleteMany(...args),
    },
    userCard: table(),
    card: table(),
    session: table(),
    lecture: table(),
    userSetting: table(),
    aiUsage: table(),
    authSession: table(),
  };
  const transaction = vi.fn((fn: (t: typeof tx) => unknown) => fn(tx));
  return { tx, userFindUnique, userDeleteMany, transaction };
});

vi.mock('../src/lib/server/prisma', () => ({
  prisma: {
    ...mocks.tx,
    $transaction: mocks.transaction,
  },
}));

import {
  LEGACY_OWNER_ID,
  claimLegacyData,
  claimLegacyDataInTx,
  legacyOwnerExists,
} from '../src/lib/server/claim';

const TABLES = ['userCard', 'card', 'session', 'lecture', 'userSetting', 'aiUsage', 'authSession'] as const;

beforeEach(() => {
  mocks.userFindUnique.mockReset();
  mocks.userDeleteMany.mockReset();
  mocks.transaction.mockClear();
  for (const t of TABLES) {
    mocks.tx[t].updateMany.mockReset();
    mocks.tx[t].count.mockReset();
    mocks.tx[t].count.mockResolvedValue(0);
  }
});

describe('legacyOwnerExists', () => {
  it('is true while the placeholder user is still there', async () => {
    mocks.userFindUnique.mockResolvedValue({ id: LEGACY_OWNER_ID });
    expect(await legacyOwnerExists()).toBe(true);
  });

  it('is false once the placeholder is gone', async () => {
    mocks.userFindUnique.mockResolvedValue(null);
    expect(await legacyOwnerExists()).toBe(false);
  });
});

describe('claimLegacyData', () => {
  it('re-homes all seven tables onto the new user and drops the placeholder', async () => {
    mocks.userFindUnique.mockResolvedValue({ id: LEGACY_OWNER_ID });

    await claimLegacyData('alice');

    expect(mocks.tx.userCard.updateMany).toHaveBeenCalledWith({
      where: { userId: LEGACY_OWNER_ID },
      data: { userId: 'alice' },
    });
    expect(mocks.tx.card.updateMany).toHaveBeenCalledWith({
      where: { ownerId: LEGACY_OWNER_ID },
      data: { ownerId: 'alice' },
    });
    expect(mocks.tx.session.updateMany).toHaveBeenCalledWith({
      where: { userId: LEGACY_OWNER_ID },
      data: { userId: 'alice' },
    });
    expect(mocks.tx.lecture.updateMany).toHaveBeenCalledWith({
      where: { userId: LEGACY_OWNER_ID },
      data: { userId: 'alice' },
    });
    expect(mocks.tx.userSetting.updateMany).toHaveBeenCalledWith({
      where: { userId: LEGACY_OWNER_ID },
      data: { userId: 'alice' },
    });
    expect(mocks.tx.aiUsage.updateMany).toHaveBeenCalledWith({
      where: { userId: LEGACY_OWNER_ID },
      data: { userId: 'alice' },
    });
    expect(mocks.tx.authSession.updateMany).toHaveBeenCalledWith({
      where: { userId: LEGACY_OWNER_ID },
      data: { userId: 'alice' },
    });
    expect(mocks.userDeleteMany).toHaveBeenCalledWith({ where: { id: LEGACY_OWNER_ID } });
  });

  it('refuses to drop the placeholder while rows still reference it', async () => {
    mocks.userFindUnique.mockResolvedValue({ id: LEGACY_OWNER_ID });
    mocks.tx.userCard.count.mockResolvedValue(5);

    await expect(claimLegacyData('alice')).rejects.toThrow(/Refusing to drop legacy-owner/);
    expect(mocks.userDeleteMany).not.toHaveBeenCalled();
  });

  it('is a no-op when the placeholder is already gone', async () => {
    mocks.userFindUnique.mockResolvedValue(null);

    await expect(claimLegacyData('alice')).resolves.toBeUndefined();
    expect(mocks.tx.userCard.updateMany).not.toHaveBeenCalled();
    expect(mocks.userDeleteMany).not.toHaveBeenCalled();
  });
});

describe('claimLegacyDataInTx', () => {
  it('claims inside the caller transaction without opening one of its own', async () => {
    mocks.userFindUnique.mockResolvedValue({ id: LEGACY_OWNER_ID });

    await claimLegacyDataInTx(mocks.tx as unknown as Prisma.TransactionClient, 'bob');

    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.tx.session.updateMany).toHaveBeenCalledWith({
      where: { userId: LEGACY_OWNER_ID },
      data: { userId: 'bob' },
    });
    expect(mocks.userDeleteMany).toHaveBeenCalledWith({ where: { id: LEGACY_OWNER_ID } });
  });

  it('is a no-op when the placeholder is already gone', async () => {
    mocks.userFindUnique.mockResolvedValue(null);

    await expect(
      claimLegacyDataInTx(mocks.tx as unknown as Prisma.TransactionClient, 'bob'),
    ).resolves.toBeUndefined();
    expect(mocks.userDeleteMany).not.toHaveBeenCalled();
  });
});

// One-time hand-over of the pre-multi-user data to the first real account.
import { prisma } from './prisma';

export const LEGACY_OWNER_ID = 'legacy-owner';

/** True while the placeholder owner still holds the pre-migration rows. */
export async function legacyOwnerExists(): Promise<boolean> {
  const row = await prisma.user.findUnique({
    where: { id: LEGACY_OWNER_ID },
    select: { id: true },
  });
  return row !== null;
}

/** Re-home every legacy row onto userId, then drop the placeholder. */
export async function claimLegacyData(userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.userCard.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
    await tx.card.updateMany({ where: { ownerId: LEGACY_OWNER_ID }, data: { ownerId: userId } });
    await tx.session.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
    await tx.lecture.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
    await tx.userSetting.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
    await tx.aiUsage.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
    await tx.authSession.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });

    // Every relation is ON DELETE CASCADE: a missed table would silently delete real data.
    const leftovers = await Promise.all([
      tx.userCard.count({ where: { userId: LEGACY_OWNER_ID } }),
      tx.card.count({ where: { ownerId: LEGACY_OWNER_ID } }),
      tx.session.count({ where: { userId: LEGACY_OWNER_ID } }),
      tx.lecture.count({ where: { userId: LEGACY_OWNER_ID } }),
      tx.userSetting.count({ where: { userId: LEGACY_OWNER_ID } }),
      tx.aiUsage.count({ where: { userId: LEGACY_OWNER_ID } }),
      tx.authSession.count({ where: { userId: LEGACY_OWNER_ID } }),
    ]);
    if (leftovers.some((n) => n > 0)) {
      throw new Error(
        `Refusing to drop ${LEGACY_OWNER_ID}: rows still reference it (${leftovers.join('/')}).`,
      );
    }
    await tx.user.delete({ where: { id: LEGACY_OWNER_ID } });
  });
}

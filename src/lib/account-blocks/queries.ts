import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { BlockNotice } from "@/lib/account-blocks/schemas";

type BlockDb = Pick<PrismaClient, "accountBlock">;

/**
 * The text of the user's active block, or null. One indexed lookup through the
 * partial unique index `AccountBlock_userId_active_key`. The sign-in hooks call
 * this, so it returns the notice only and nothing about who blocked the user.
 */
export async function findActiveBlockNotice(
  db: BlockDb,
  userId: string,
): Promise<BlockNotice | null> {
  return db.accountBlock.findFirst({
    where: { userId, liftedAt: null },
    select: { reason: true, nextSteps: true },
  });
}

export interface ActiveBlockDetail {
  id: string;
  reason: string;
  nextSteps: string;
  createdAt: Date;
  blockTypeName: string | null;
  /** The blocking admin's display name. */
  blockedBy: string;
}

/** The active block with its provenance, for an admin's user page. */
export async function getActiveBlock(
  db: BlockDb,
  userId: string,
): Promise<ActiveBlockDetail | null> {
  const block = await db.accountBlock.findFirst({
    where: { userId, liftedAt: null },
    select: {
      id: true,
      reason: true,
      nextSteps: true,
      createdAt: true,
      blockType: { select: { name: true } },
      createdBy: { select: { name: true, preferredName: true } },
    },
  });
  if (!block) return null;
  return {
    id: block.id,
    reason: block.reason,
    nextSteps: block.nextSteps,
    createdAt: block.createdAt,
    blockTypeName: block.blockType?.name ?? null,
    blockedBy: block.createdBy.preferredName ?? block.createdBy.name,
  };
}

export interface BlockTypeRow {
  id: string;
  name: string;
  defaultReason: string;
  defaultNextSteps: string;
  disabled: boolean;
}

/** Block types by name. Disabled ones only when asked for, as on the admin page. */
export async function listBlockTypes(
  db: Pick<PrismaClient, "blockType">,
  { includeDisabled }: { includeDisabled: boolean },
): Promise<BlockTypeRow[]> {
  const rows = await db.blockType.findMany({
    where: includeDisabled ? {} : { disabledAt: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      defaultReason: true,
      defaultNextSteps: true,
      disabledAt: true,
    },
  });
  return rows.map(({ disabledAt, ...row }) => ({
    ...row,
    disabled: disabledAt !== null,
  }));
}

import "server-only";
import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { blockTypeInput } from "@/lib/account-blocks/schemas";
import { audit, withAuditTransaction } from "@/lib/audit";

export type BlockTypeErrorCode = "INVALID_INPUT" | "NOT_FOUND" | "NAME_TAKEN";

export class BlockTypeError extends Error {
  readonly code: BlockTypeErrorCode;
  readonly fieldErrors: Record<string, string[]>;

  constructor(
    code: BlockTypeErrorCode,
    fieldErrors: Record<string, string[]> = {},
  ) {
    super(code);
    this.name = "BlockTypeError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

const idSchema = z.uuid();

function parseId(id: unknown): string {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) throw new BlockTypeError("NOT_FOUND");
  return parsed.data;
}

function parseInput(values: unknown) {
  const parsed = blockTypeInput.safeParse(values);
  if (!parsed.success) {
    throw new BlockTypeError(
      "INVALID_INPUT",
      z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    );
  }
  return parsed.data;
}

const isUniqueViolation = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** Creates a block type and its audit row in one transaction. */
export async function createBlockType(
  client: PrismaClient,
  values: unknown,
  actorId: string,
): Promise<{ id: string }> {
  const input = parseInput(values);
  try {
    return await withAuditTransaction(client, async (tx) => {
      const created = await tx.blockType.create({
        data: input,
        select: { id: true, name: true },
      });
      await audit({
        type: "BLOCK_TYPE_CREATED",
        actorType: "USER",
        actorUserId: actorId,
        metadata: { blockTypeId: created.id, name: created.name },
      });
      return { id: created.id };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new BlockTypeError("NAME_TAKEN");
    throw err;
  }
}

/**
 * Edits a block type's name and default texts. Existing blocks are a snapshot
 * and never change. An update that changes nothing writes no audit row.
 */
export async function updateBlockType(
  client: PrismaClient,
  id: unknown,
  values: unknown,
  actorId: string,
): Promise<{ changed: boolean }> {
  const blockTypeId = parseId(id);
  const input = parseInput(values);
  try {
    return await withAuditTransaction(client, async (tx) => {
      const current = await tx.blockType.findUnique({
        where: { id: blockTypeId },
      });
      if (!current) throw new BlockTypeError("NOT_FOUND");
      const fields = (
        ["name", "defaultReason", "defaultNextSteps"] as const
      ).filter((field) => current[field] !== input[field]);
      if (fields.length === 0) return { changed: false };
      await tx.blockType.update({ where: { id: blockTypeId }, data: input });
      await audit({
        type: "BLOCK_TYPE_UPDATED",
        actorType: "USER",
        actorUserId: actorId,
        metadata: { blockTypeId, name: input.name, fields },
      });
      return { changed: true };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new BlockTypeError("NAME_TAKEN");
    throw err;
  }
}

/** Disables or re-enables a block type. Types are never deleted. */
export async function setBlockTypeDisabled(
  client: PrismaClient,
  id: unknown,
  disabled: boolean,
  actorId: string,
  now: Date = new Date(),
): Promise<{ changed: boolean }> {
  const blockTypeId = parseId(id);
  return withAuditTransaction(client, async (tx) => {
    const current = await tx.blockType.findUnique({
      where: { id: blockTypeId },
    });
    if (!current) throw new BlockTypeError("NOT_FOUND");
    if ((current.disabledAt !== null) === disabled) return { changed: false };
    await tx.blockType.update({
      where: { id: blockTypeId },
      data: { disabledAt: disabled ? now : null },
    });
    await audit({
      type: "BLOCK_TYPE_UPDATED",
      actorType: "USER",
      actorUserId: actorId,
      metadata: {
        blockTypeId,
        name: current.name,
        fields: ["disabled"],
        disabled,
      },
    });
    return { changed: true };
  });
}

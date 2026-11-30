"use server";

import { revalidatePath } from "next/cache";
import {
  BlockTypeError,
  createBlockType as createService,
  setBlockTypeDisabled as setDisabledService,
  updateBlockType as updateService,
} from "@/lib/account-blocks/block-types";
import type {
  BlockTypeActionResult,
  BlockTypeFailure,
} from "@/lib/account-blocks/form";
import { requireAdmin, type AdminActor } from "@/lib/admin-api";
import { prisma } from "@/lib/prisma";

// Server actions get Next.js's Origin-against-Host check, which is the Origin
// rule for these mutations; none sets `allowedOrigins`. A block type grants
// nothing on its own, so unlike blocking a user these need no re-authentication.

const PATH = "/admin/block-types";

/**
 * The shared ladder: session, `can(actor, "manageBlockTypes")`, admin MFA and
 * the `adminMutation` rate limit, all in `requireAdmin`. A denial returns before
 * any input is read or any row is touched.
 */
async function authorize(): Promise<
  { actor: AdminActor } | { failure: BlockTypeFailure }
> {
  const guard = await requireAdmin({
    mutation: true,
    action: "manageBlockTypes",
  });
  if ("response" in guard) {
    return {
      failure: {
        ok: false,
        code: guard.response.status === 429 ? "RATE_LIMITED" : "FORBIDDEN",
      },
    };
  }
  return { actor: guard.actor };
}

function toFailure(err: unknown): BlockTypeActionResult {
  if (!(err instanceof BlockTypeError)) throw err;
  if (err.code === "INVALID_INPUT") {
    return { ok: false, code: err.code, fieldErrors: err.fieldErrors };
  }
  return { ok: false, code: err.code };
}

export async function createBlockType(
  values: unknown,
): Promise<BlockTypeActionResult> {
  const authorized = await authorize();
  if ("failure" in authorized) return authorized.failure;
  try {
    await createService(prisma, values, authorized.actor.id);
  } catch (err) {
    return toFailure(err);
  }
  revalidatePath(PATH);
  return { ok: true };
}

export async function updateBlockType(
  id: unknown,
  values: unknown,
): Promise<BlockTypeActionResult> {
  const authorized = await authorize();
  if ("failure" in authorized) return authorized.failure;
  try {
    const { changed } = await updateService(
      prisma,
      id,
      values,
      authorized.actor.id,
    );
    if (!changed) return { ok: true, unchanged: true };
  } catch (err) {
    const failure = toFailure(err);
    if (!failure.ok && failure.code === "NOT_FOUND") revalidatePath(PATH);
    return failure;
  }
  revalidatePath(PATH);
  return { ok: true };
}

export async function setBlockTypeDisabled(
  id: unknown,
  disabled: unknown,
): Promise<BlockTypeActionResult> {
  const authorized = await authorize();
  if ("failure" in authorized) return authorized.failure;
  if (typeof disabled !== "boolean") {
    return { ok: false, code: "INVALID_INPUT", fieldErrors: {} };
  }
  try {
    const { changed } = await setDisabledService(
      prisma,
      id,
      disabled,
      authorized.actor.id,
    );
    if (!changed) return { ok: true, unchanged: true };
  } catch (err) {
    const failure = toFailure(err);
    if (!failure.ok && failure.code === "NOT_FOUND") revalidatePath(PATH);
    return failure;
  }
  revalidatePath(PATH);
  return { ok: true };
}

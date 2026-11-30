import { z } from "zod";

// Pure: zod only, no database and no `server-only`, so the route, the server
// actions and the client dialogs share one set of limits. The database CHECKs in
// the account_blocks migration mirror these numbers.

export const BLOCK_TEXT_MAX = 1000;
export const BLOCK_TYPE_NAME_MAX = 80;

/** A reason or next-steps text. Free text, shown to the blocked user as plain text. */
export const blockText = z.string().trim().min(1).max(BLOCK_TEXT_MAX);

export const blockBody = z.strictObject({
  blockTypeId: z.uuid().nullable().default(null),
  reason: blockText,
  nextSteps: blockText,
});

export type BlockBody = z.output<typeof blockBody>;
export type BlockInput = z.input<typeof blockBody>;

export const blockTypeInput = z.strictObject({
  name: z.string().trim().min(1).max(BLOCK_TYPE_NAME_MAX),
  defaultReason: blockText,
  defaultNextSteps: blockText,
});

export type BlockTypeInput = z.output<typeof blockTypeInput>;

/** The text the blocked user reads on the sign-in screen. */
export interface BlockNotice {
  reason: string;
  nextSteps: string;
}

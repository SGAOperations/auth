// Pure and client-safe: what the block types server actions return and the copy
// the manager shows for each failure. Exhaustive, so a new code fails the
// typecheck until it has copy.

export type BlockTypeActionResult =
  | { ok: true; unchanged?: true }
  | {
      ok: false;
      code: "FORBIDDEN" | "RATE_LIMITED" | "NOT_FOUND" | "NAME_TAKEN";
    }
  | {
      ok: false;
      code: "INVALID_INPUT";
      fieldErrors: Record<string, string[]>;
    };

export type BlockTypeFailure = Extract<BlockTypeActionResult, { ok: false }>;

export const BLOCK_TYPE_FAILURE_COPY: Record<BlockTypeFailure["code"], string> =
  {
    FORBIDDEN: "You don't have permission to do that.",
    RATE_LIMITED: "Too many requests. Try again later.",
    NOT_FOUND: "That block type no longer exists. The page has been refreshed.",
    NAME_TAKEN: "A block type with that name already exists.",
    INVALID_INPUT: "Check the details and try again.",
  };

export const BLOCK_TYPE_UNEXPECTED_COPY = "Something went wrong. Try again.";

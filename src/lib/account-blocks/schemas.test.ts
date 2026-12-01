import { describe, expect, it } from "vitest";
import {
  BLOCK_TEXT_MAX,
  BLOCK_TYPE_NAME_MAX,
  blockBody,
  blockTypeInput,
} from "./schemas";

const TYPE_ID = "0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b";

describe("blockBody", () => {
  it("trims both texts and defaults the type to none", () => {
    expect(
      blockBody.parse({
        reason: "  Policy breach \n",
        nextSteps: " Email us ",
      }),
    ).toEqual({
      blockTypeId: null,
      reason: "Policy breach",
      nextSteps: "Email us",
    });
  });

  it("accepts a block type id", () => {
    expect(
      blockBody.parse({ blockTypeId: TYPE_ID, reason: "a", nextSteps: "b" })
        .blockTypeId,
    ).toBe(TYPE_ID);
  });

  it.each(["", "   ", "\n\t"])("rejects blank text %j", (blank) => {
    expect(blockBody.safeParse({ reason: blank, nextSteps: "b" }).success).toBe(
      false,
    );
    expect(blockBody.safeParse({ reason: "a", nextSteps: blank }).success).toBe(
      false,
    );
  });

  it("allows exactly the maximum length and rejects one more", () => {
    const max = "x".repeat(BLOCK_TEXT_MAX);
    expect(blockBody.safeParse({ reason: max, nextSteps: max }).success).toBe(
      true,
    );
    expect(
      blockBody.safeParse({ reason: `${max}x`, nextSteps: "b" }).success,
    ).toBe(false);
    expect(
      blockBody.safeParse({ reason: "a", nextSteps: `${max}x` }).success,
    ).toBe(false);
  });

  it("measures the limit after trimming", () => {
    const max = "x".repeat(BLOCK_TEXT_MAX);
    expect(
      blockBody.safeParse({ reason: ` ${max} `, nextSteps: "b" }).success,
    ).toBe(true);
  });

  it("rejects a malformed type id and unknown keys", () => {
    expect(
      blockBody.safeParse({
        blockTypeId: "not-a-uuid",
        reason: "a",
        nextSteps: "b",
      }).success,
    ).toBe(false);
    expect(
      blockBody.safeParse({ reason: "a", nextSteps: "b", userId: "x" }).success,
    ).toBe(false);
  });
});

describe("blockTypeInput", () => {
  const valid = { name: "Policy", defaultReason: "a", defaultNextSteps: "b" };

  it("trims the name", () => {
    expect(blockTypeInput.parse({ ...valid, name: "  Policy  " }).name).toBe(
      "Policy",
    );
  });

  it("limits the name", () => {
    expect(
      blockTypeInput.safeParse({
        ...valid,
        name: "n".repeat(BLOCK_TYPE_NAME_MAX),
      }).success,
    ).toBe(true);
    expect(
      blockTypeInput.safeParse({
        ...valid,
        name: "n".repeat(BLOCK_TYPE_NAME_MAX + 1),
      }).success,
    ).toBe(false);
    expect(blockTypeInput.safeParse({ ...valid, name: "  " }).success).toBe(
      false,
    );
  });

  it("limits the default texts", () => {
    expect(
      blockTypeInput.safeParse({
        ...valid,
        defaultReason: "x".repeat(BLOCK_TEXT_MAX + 1),
      }).success,
    ).toBe(false);
    expect(
      blockTypeInput.safeParse({ ...valid, defaultNextSteps: " " }).success,
    ).toBe(false);
  });
});

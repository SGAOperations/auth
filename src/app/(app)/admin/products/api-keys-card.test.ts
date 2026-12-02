import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock the server actions so we can control what they return.
const mocks = vi.hoisted(() => ({
  createProductApiKey: vi.fn(),
  revokeProductApiKey: vi.fn(),
}));

vi.mock("./actions", () => ({
  createProductApiKey: mocks.createProductApiKey,
  revokeProductApiKey: mocks.revokeProductApiKey,
}));

import {
  createProductApiKey,
  revokeProductApiKey,
} from "./actions";

// The retry pattern used in ApiKeysCard's create handler
// (mirrors product-form.tsx:170-173 and delete-product-dialog.tsx:56-58).
// Returns null when the prompt is cancelled, the final result otherwise.
async function runCreate(
  prompt: () => Promise<boolean>,
  productId: string,
  name: string,
) {
  let result = await createProductApiKey(productId, name);
  if (!result.ok && result.code === "REAUTH_REQUIRED") {
    if (!(await prompt())) return null;
    result = await createProductApiKey(productId, name);
  }
  return result;
}

// The retry pattern used in ApiKeysCard's revoke handler.
async function runRevoke(
  prompt: () => Promise<boolean>,
  productId: string,
  keyId: string,
) {
  let result = await revokeProductApiKey(productId, keyId);
  if (!result.ok && result.code === "REAUTH_REQUIRED") {
    if (!(await prompt())) return null;
    result = await revokeProductApiKey(productId, keyId);
  }
  return result;
}

const PRODUCT_ID = "0192ab3c-0000-7f60-8a1b-000000000001";
const KEY_ID = "0192ab3c-0000-7f60-8a1b-000000000002";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("create handler — REAUTH_REQUIRED", () => {
  it("calls prompt() and retries when the action returns REAUTH_REQUIRED", async () => {
    const prompt = vi.fn().mockResolvedValue(true);
    mocks.createProductApiKey
      .mockResolvedValueOnce({ ok: false, code: "REAUTH_REQUIRED" })
      .mockResolvedValueOnce({ ok: true, key: "sgak_abc_xyz" });

    const result = await runCreate(prompt, PRODUCT_ID, "prod");

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(createProductApiKey).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ ok: true, key: "sgak_abc_xyz" });
  });

  it("does not retry when the prompt is cancelled", async () => {
    const prompt = vi.fn().mockResolvedValue(false);
    mocks.createProductApiKey.mockResolvedValueOnce({
      ok: false,
      code: "REAUTH_REQUIRED",
    });

    const result = await runCreate(prompt, PRODUCT_ID, "prod");

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(createProductApiKey).toHaveBeenCalledTimes(1);
    expect(result).toBeNull();
  });

  it("surfaces a second REAUTH_REQUIRED rather than looping", async () => {
    const prompt = vi.fn().mockResolvedValue(true);
    mocks.createProductApiKey.mockResolvedValue({
      ok: false,
      code: "REAUTH_REQUIRED",
    });

    const result = await runCreate(prompt, PRODUCT_ID, "prod");

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(createProductApiKey).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ ok: false, code: "REAUTH_REQUIRED" });
  });
});

describe("revoke handler — REAUTH_REQUIRED", () => {
  it("calls prompt() and retries when the action returns REAUTH_REQUIRED", async () => {
    const prompt = vi.fn().mockResolvedValue(true);
    mocks.revokeProductApiKey
      .mockResolvedValueOnce({ ok: false, code: "REAUTH_REQUIRED" })
      .mockResolvedValueOnce({ ok: true });

    const result = await runRevoke(prompt, PRODUCT_ID, KEY_ID);

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(revokeProductApiKey).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ ok: true });
  });

  it("does not retry when the prompt is cancelled", async () => {
    const prompt = vi.fn().mockResolvedValue(false);
    mocks.revokeProductApiKey.mockResolvedValueOnce({
      ok: false,
      code: "REAUTH_REQUIRED",
    });

    const result = await runRevoke(prompt, PRODUCT_ID, KEY_ID);

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(revokeProductApiKey).toHaveBeenCalledTimes(1);
    expect(result).toBeNull();
  });

  it("surfaces a second REAUTH_REQUIRED rather than looping", async () => {
    const prompt = vi.fn().mockResolvedValue(true);
    mocks.revokeProductApiKey.mockResolvedValue({
      ok: false,
      code: "REAUTH_REQUIRED",
    });

    const result = await runRevoke(prompt, PRODUCT_ID, KEY_ID);

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(revokeProductApiKey).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ ok: false, code: "REAUTH_REQUIRED" });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  setDisabled: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/admin-api", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/account-blocks/block-types", async () => {
  const { BlockTypeError } = await vi.importActual<
    typeof import("@/lib/account-blocks/block-types")
  >("@/lib/account-blocks/block-types");
  return {
    BlockTypeError,
    createBlockType: mocks.create,
    updateBlockType: mocks.update,
    setBlockTypeDisabled: mocks.setDisabled,
  };
});

import { BlockTypeError } from "@/lib/account-blocks/block-types";
import {
  createBlockType,
  setBlockTypeDisabled,
  updateBlockType,
} from "./actions";

const ID = "0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b";
const values = { name: "Policy", defaultReason: "a", defaultNextSteps: "b" };

const calls = {
  createBlockType: () => createBlockType(values),
  updateBlockType: () => updateBlockType(ID, values),
  setBlockTypeDisabled: () => setBlockTypeDisabled(ID, true),
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireAdmin.mockResolvedValue({ actor: { id: "admin-1" } });
  mocks.create.mockResolvedValue({ id: ID });
  mocks.update.mockResolvedValue({ changed: true });
  mocks.setDisabled.mockResolvedValue({ changed: true });
});

describe("the admin guard", () => {
  it.each(Object.entries(calls))(
    "%s is a mutation gated on manageBlockTypes",
    async (_name, call) => {
      await call();
      expect(mocks.requireAdmin).toHaveBeenCalledWith({
        mutation: true,
        action: "manageBlockTypes",
      });
    },
  );

  it.each(Object.entries(calls))(
    "%s returns FORBIDDEN for a 401 or 403 and never calls the service",
    async (_name, call) => {
      for (const status of [401, 403]) {
        mocks.requireAdmin.mockResolvedValue({
          response: new Response(null, { status }),
        });
        expect(await call()).toEqual({ ok: false, code: "FORBIDDEN" });
      }
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.setDisabled).not.toHaveBeenCalled();
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    },
  );

  it.each(Object.entries(calls))(
    "%s returns RATE_LIMITED for a 429",
    async (_name, call) => {
      mocks.requireAdmin.mockResolvedValue({
        response: new Response(null, { status: 429 }),
      });
      expect(await call()).toEqual({ ok: false, code: "RATE_LIMITED" });
      expect(mocks.create).not.toHaveBeenCalled();
    },
  );
});

describe("createBlockType", () => {
  it("passes the input through unparsed, with the actor id", async () => {
    await createBlockType("not even an object");
    expect(mocks.create).toHaveBeenCalledWith(
      {},
      "not even an object",
      "admin-1",
    );
  });

  it("revalidates the page and returns ok", async () => {
    expect(await createBlockType(values)).toEqual({ ok: true });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/block-types");
  });

  it("maps NAME_TAKEN", async () => {
    mocks.create.mockRejectedValue(new BlockTypeError("NAME_TAKEN"));
    expect(await createBlockType(values)).toEqual({
      ok: false,
      code: "NAME_TAKEN",
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("maps INVALID_INPUT with its field errors", async () => {
    mocks.create.mockRejectedValue(
      new BlockTypeError("INVALID_INPUT", { name: ["Too short"] }),
    );
    expect(await createBlockType(values)).toEqual({
      ok: false,
      code: "INVALID_INPUT",
      fieldErrors: { name: ["Too short"] },
    });
  });

  it("rethrows an unexpected error", async () => {
    mocks.create.mockRejectedValue(new Error("db down"));
    await expect(createBlockType(values)).rejects.toThrow("db down");
  });
});

describe("updateBlockType", () => {
  it("returns unchanged without revalidating when nothing changed", async () => {
    mocks.update.mockResolvedValue({ changed: false });
    expect(await updateBlockType(ID, values)).toEqual({
      ok: true,
      unchanged: true,
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("maps NOT_FOUND and refreshes the page", async () => {
    mocks.update.mockRejectedValue(new BlockTypeError("NOT_FOUND"));
    expect(await updateBlockType(ID, values)).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/block-types");
  });

  it("maps NAME_TAKEN", async () => {
    mocks.update.mockRejectedValue(new BlockTypeError("NAME_TAKEN"));
    expect(await updateBlockType(ID, values)).toEqual({
      ok: false,
      code: "NAME_TAKEN",
    });
  });
});

describe("setBlockTypeDisabled", () => {
  it("rejects a non-boolean without calling the service", async () => {
    expect(await setBlockTypeDisabled(ID, "yes")).toEqual({
      ok: false,
      code: "INVALID_INPUT",
      fieldErrors: {},
    });
    expect(mocks.setDisabled).not.toHaveBeenCalled();
  });

  it("revalidates once when the state changed", async () => {
    expect(await setBlockTypeDisabled(ID, true)).toEqual({ ok: true });
    expect(mocks.setDisabled).toHaveBeenCalledWith({}, ID, true, "admin-1");
    expect(mocks.revalidatePath).toHaveBeenCalledTimes(1);
  });

  it("returns unchanged when the state already matched", async () => {
    mocks.setDisabled.mockResolvedValue({ changed: false });
    expect(await setBlockTypeDisabled(ID, false)).toEqual({
      ok: true,
      unchanged: true,
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});

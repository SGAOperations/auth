import { describe, expect, it } from "vitest";
import { betterAuth } from "better-auth";
import { buildAuthOptions } from "@/lib/auth/options";
import { prisma } from "@/lib/prisma";
import { createRateLimiter } from "@/lib/rate-limit/limiter";
import { createMemoryBackend } from "@/lib/rate-limit/memory-backend";
import {
  buildSessionEndpointDeps,
  createSessionEndpoint,
} from "@/lib/sgauth-session/handler";
import { createAdmin, createPrimaryAdmin, createUser } from "@/test/factories";
import { testLockout } from "@/test/lockout-options";

const BASE_URL = "http://localhost:3000";
const PASSWORD = "correct-horse-battery-staple";

const TEXT = {
  reason: "Policy breach\nSecond line",
  nextSteps: "Email sga@northeastern.edu",
};

const auth = betterAuth(
  buildAuthOptions({
    prisma,
    baseURL: BASE_URL,
    secret: "s".repeat(32),
    lockout: testLockout(),
  }),
);

const endpoint = createSessionEndpoint(
  buildSessionEndpointDeps({
    auth,
    prisma,
    limiter: createRateLimiter({
      backend: createMemoryBackend(),
      log: { error: () => undefined },
    }),
    log: { warn: () => undefined },
  }),
);

async function signIn(email: string): Promise<string> {
  const result = await auth.api.signInEmail({
    body: { email, password: PASSWORD },
    returnHeaders: true,
  });
  return result.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ");
}

const refusal = (email: string) =>
  signIn(email).then(
    () => null,
    (error: unknown) => error,
  );

async function blockUser(userId: string, createdById: string) {
  return prisma.accountBlock.create({
    data: { userId, createdById, ...TEXT },
  });
}

describe("sign-in refusal", () => {
  it("refuses a password sign-in with ACCOUNT_BLOCKED and the admin's text, and creates no session", async () => {
    const admin = await createAdmin();
    const user = await createUser({ password: PASSWORD });
    await blockUser(user.id, admin.id);

    expect(await refusal(user.email)).toMatchObject({
      statusCode: 403,
      body: { code: "ACCOUNT_BLOCKED", block: TEXT },
    });
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
  });

  it("carries the text through Better Auth's HTTP handler to the client", async () => {
    const admin = await createAdmin();
    const user = await createUser({ password: PASSWORD });
    await blockUser(user.id, admin.id);

    const response = await auth.handler(
      new Request(`${BASE_URL}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE_URL },
        body: JSON.stringify({ email: user.email, password: PASSWORD }),
      }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "ACCOUNT_BLOCKED",
      block: TEXT,
    });
  });

  it("records the refusal as LOGIN_FAILED with the ACCOUNT_BLOCKED reason", async () => {
    const admin = await createAdmin();
    const user = await createUser({ password: PASSWORD });
    await blockUser(user.id, admin.id);
    await refusal(user.email);

    const rows = await prisma.auditEvent.findMany({
      where: { targetId: user.id, type: "LOGIN_FAILED" },
    });
    expect(rows.map((row) => row.metadata)).toContainEqual({
      reason: "ACCOUNT_BLOCKED",
    });
  });

  it("keeps the block off a wrong password: an outsider learns nothing", async () => {
    const admin = await createAdmin();
    const user = await createUser({ password: PASSWORD });
    await blockUser(user.id, admin.id);

    const wrong = await auth.api
      .signInEmail({
        body: { email: user.email, password: "wrong-password-1" },
      })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(wrong).toMatchObject({
      body: { code: "INVALID_EMAIL_OR_PASSWORD" },
    });
    expect(JSON.stringify(wrong)).not.toContain("Policy breach");
  });

  it("lifting the block restores sign-in", async () => {
    const admin = await createAdmin();
    const user = await createUser({ password: PASSWORD });
    const block = await blockUser(user.id, admin.id);
    expect(await refusal(user.email)).not.toBeNull();

    await prisma.accountBlock.update({
      where: { id: block.id },
      data: { liftedAt: new Date(), liftedById: admin.id },
    });
    expect(await signIn(user.email)).not.toBe("");
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(1);
  });
});

describe("an existing session", () => {
  const product = (cookie: string) =>
    endpoint.full(
      new Request(`${BASE_URL}/api/sgauth/session`, { headers: { cookie } }),
    );

  it("is rejected by get-session and by the product endpoint, and its rows are deleted", async () => {
    const admin = await createAdmin();
    const user = await createUser({ password: PASSWORD });
    const cookie = await signIn(user.email);
    expect((await product(cookie)).status).toBe(200);

    // The race the hook closes: a session survives a block that committed
    // after it was created.
    await blockUser(user.id, admin.id);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(1);

    expect(
      await auth.api.getSession({ headers: new Headers({ cookie }) }).then(
        () => null,
        (error: unknown) => error,
      ),
    ).toMatchObject({
      statusCode: 401,
      body: { code: "ACCOUNT_BLOCKED" },
    });
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    expect((await product(cookie)).status).toBe(401);
  });
});

describe("the database backstops", () => {
  it("allows one active block per user, and a new one after a lift", async () => {
    const admin = await createAdmin();
    const user = await createUser();
    const first = await blockUser(user.id, admin.id);
    await expect(blockUser(user.id, admin.id)).rejects.toThrow();

    await prisma.accountBlock.update({
      where: { id: first.id },
      data: { liftedAt: new Date(), liftedById: admin.id },
    });
    await blockUser(user.id, admin.id);
    expect(
      await prisma.accountBlock.count({ where: { userId: user.id } }),
    ).toBe(2);
  });

  it("refuses a self-block", async () => {
    const admin = await createAdmin();
    await expect(blockUser(admin.id, admin.id)).rejects.toThrow();
    expect(
      await prisma.accountBlock.count({ where: { userId: admin.id } }),
    ).toBe(0);
  });

  it("refuses a block on the Primary Admin", async () => {
    const admin = await createAdmin();
    class Rollback extends Error {}
    // A Primary Admin is never committed: the transaction always rolls back.
    const outcome = await prisma
      .$transaction(async (tx) => {
        const primary = await createPrimaryAdmin({}, tx);
        await tx.accountBlock.create({
          data: { userId: primary.id, createdById: admin.id, ...TEXT },
        });
        throw new Rollback();
      })
      .catch((error: unknown) => error);
    expect(outcome).not.toBeInstanceOf(Rollback);
    expect(outcome).toBeInstanceOf(Error);
  });

  it("refuses blank or oversized text and a lift without a lifter", async () => {
    const admin = await createAdmin();
    const user = await createUser();
    const base = { userId: user.id, createdById: admin.id, ...TEXT };
    await expect(
      prisma.accountBlock.create({ data: { ...base, reason: "   " } }),
    ).rejects.toThrow();
    await expect(
      prisma.accountBlock.create({
        data: { ...base, nextSteps: "x".repeat(1001) },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.accountBlock.create({ data: { ...base, liftedAt: new Date() } }),
    ).rejects.toThrow();
    expect(
      await prisma.accountBlock.count({ where: { userId: user.id } }),
    ).toBe(0);
  });
});

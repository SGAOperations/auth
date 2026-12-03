import "server-only";
import type { BetterAuthOptions } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
  isAPIError,
} from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { findActiveBlockNotice } from "@/lib/account-blocks/queries";
import {
  AUTH_ERROR_CODES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  VERIFICATION_TOKEN_TTL_SECONDS,
  isAllowedSignupEmail,
  normalizeEmail,
} from "@/lib/auth/policy";
import {
  SESSION_OPTIONS,
  initialSessionWindow,
} from "@/lib/auth/session-lifetime";
import { NOOP_ANALYTICS, type Analytics } from "@/lib/analytics/analytics";
import { createAuthAnalyticsHooks } from "@/lib/auth/analytics-hooks";
import { createAuthAuditHooks } from "@/lib/auth/audit-hooks";
import {
  rehashLegacyPassword,
  verifyPassword,
} from "@/lib/auth/legacy-password";
import { createLockoutHooks, type Defer } from "@/lib/auth/lockout-hooks";
import {
  RESET_PASSWORD_TOKEN_TTL_SECONDS,
  RESET_PASSWORD_VERIFICATION_STORAGE,
  createOnPasswordReset,
  createSendResetPassword,
} from "@/lib/auth/password-reset";
import type { DeviceCookie } from "@/lib/auth/known-device";
import {
  CHANGE_PASSWORD_PATH,
  createPasswordChangeHooks,
} from "@/lib/auth/password-change";
import type { Mailer } from "@/lib/email/mailer";
import { createRateLimiter, type RateLimiter } from "@/lib/rate-limit/limiter";
import { createMemoryBackend } from "@/lib/rate-limit/memory-backend";
import { setRequestUserId } from "@/lib/log/context";
import { checkDisplayName } from "@/lib/auth/display-name";
import { reclaimUnverifiedAccount } from "@/lib/auth/repeat-signup";
import { createSecurityNoticeHooks } from "@/lib/auth/security-notices";
import { hasPassword } from "@/lib/set-password/service";
import { tokenLinkUrl } from "@/lib/token-links/actions";
import { uuidv7 } from "@/lib/uuid-v7";

/**
 * Endpoint paths allowed to create a user outside the sign-up domain rule.
 * Empty until the admin user-creation endpoint lands. Creation with no
 * endpoint context at all (trusted server code, such as import scripts) is
 * always allowed.
 */
export const ADMIN_USER_CREATION_PATHS: readonly string[] = [];

interface AuthOptionsInput {
  prisma: PrismaClient;
  baseURL: string;
  secret: string;
  /** Versioned secrets, current first; see `BETTER_AUTH_SECRETS`. */
  secrets?: { version: number; value: string }[];
  trustedOrigins?: BetterAuthOptions["trustedOrigins"];
  /** Cookie attributes from `buildCookieOptions`; config.ts supplies them. */
  advanced?: BetterAuthOptions["advanced"];
  /** Defaults to a no-op, so tests and scripts never send. */
  analytics?: Analytics;
  /** Account lockout and the known-device exemption (docs/LOCKOUT.md). */
  lockout: {
    /** Sends the lock notice, the unlock link and the verification email. */
    mailer: Mailer;
    deviceCookie: DeviceCookie;
    /** Runs a task after the response; the default runs it inline. */
    defer?: Defer;
  };
  /**
   * The limiter for the change-password policy, checked inside the Better Auth
   * hook. config.ts passes the shared Upstash-backed one. Left out, each call
   * builds its own in-memory limiter, which is what tests want.
   */
  rateLimiter?: Pick<RateLimiter, "check">;
  /**
   * A self-sign-up for the address of an ACTIVE account with no password
   * (AUTH-T22). Sends that account a set-password link; the sign-up answer is
   * unchanged. Left out, such a sign-up does nothing.
   */
  onPasswordlessSignUp?: (user: {
    id: string;
    email: string;
    name: string;
  }) => Promise<void>;
  /**
   * Where a failed set-password send is logged. Injected because importing
   * `@/lib/log` here would parse the server env when this module loads; config.ts
   * supplies the real logger. Defaults to a no-op.
   */
  logger?: {
    error: (message: string, fields?: Record<string, unknown>) => void;
  };
}

// Lenient on purpose: anything that does not parse is left to the endpoint's
// own validation.
const credentialsBody = z.looseObject({ email: z.string() });
const passwordBody = z.looseObject({ password: z.string() });

const sessionResult = z.looseObject({
  user: z.looseObject({ id: z.string(), status: z.string() }),
});

const sessionList = z.array(z.looseObject({ token: z.unknown() }));

// Never 403: the sign-up endpoint turns a 403 from user creation into its
// generic duplicate-account success.
function domainNotAllowed() {
  return APIError.from(
    "BAD_REQUEST",
    AUTH_ERROR_CODES.EMAIL_DOMAIN_NOT_ALLOWED,
  );
}

export function buildAuthOptions({
  prisma,
  baseURL,
  secret,
  secrets,
  trustedOrigins,
  advanced,
  analytics = NOOP_ANALYTICS,
  lockout,
  rateLimiter = createRateLimiter({
    backend: createMemoryBackend(),
    // The memory backend never rejects, so nothing is ever logged.
    log: { error() {} },
  }),
  onPasswordlessSignUp,
  logger = { error: () => {} },
}: AuthOptionsInput) {
  const linkOrigin = new URL(baseURL).origin;
  const auditHooks = createAuthAuditHooks(prisma);
  const analyticsHooks = createAuthAnalyticsHooks(analytics);
  const lockoutHooks = createLockoutHooks({
    prisma,
    mailer: lockout.mailer,
    deviceCookie: lockout.deviceCookie,
    linkOrigin,
    defer: lockout.defer,
    auditHooks,
  });
  const passwordChange = createPasswordChangeHooks({
    prisma,
    mailer: lockout.mailer,
    deviceCookie: lockout.deviceCookie,
    auditHooks,
    lockoutHooks,
    rateLimiter,
  });
  const securityNotices = createSecurityNoticeHooks({
    prisma,
    mailer: lockout.mailer,
  });

  // Runs only after a successful sign-in, so a wrong, unverified or
  // deactivated sign-in never re-hashes. The sign-in has already succeeded:
  // a failure here is logged without the error and the account stays bcrypt
  // until the next login retries.
  async function rehashAfterSignIn(ctx: {
    body?: unknown;
    headers?: Headers;
    request?: Request;
    context: {
      logger: { error: (message: string, ...args: unknown[]) => void };
      newSession?: { user: { id: string } } | null;
      returned?: unknown;
      password: { hash: (password: string) => Promise<string> };
    };
  }) {
    if (isAPIError(ctx.context.returned)) return;
    const userId = ctx.context.newSession?.user.id;
    const body = passwordBody.safeParse(ctx.body);
    if (!userId || !body.success) return;
    try {
      const rehashed = await rehashLegacyPassword(prisma, {
        userId,
        password: body.data.password,
        hash: ctx.context.password.hash,
      });
      if (rehashed) await auditHooks.passwordRehashed(ctx, userId);
    } catch {
      ctx.context.logger.error("Failed to re-hash legacy password", {
        userId,
      });
    }
  }

  return {
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    baseURL,
    secret,
    ...(secrets ? { secrets } : {}),
    trustedOrigins,
    // /verify-email: disabled so a GET never consumes the token; the
    // /verify-email page and its POST call `auth.api.verifyEmail` in-process
    // instead. /verify-password: over HTTP it is a password oracle for any
    // session holder, with no rate limit and no lockout; re-auth replaces it.
    // Server-side `auth.api` calls are unaffected by either.
    disabledPaths: ["/verify-email", "/verify-password"],
    session: SESSION_OPTIONS,
    // Reset tokens are hashed at rest; every other identifier stays plain.
    verification: { storeIdentifier: RESET_PASSWORD_VERIFICATION_STORAGE },
    advanced: {
      ...advanced,
      database: { generateId: false },
      // Vercel overwrites x-forwarded-for with the client IP, so it is a single
      // value. Better Auth trusts only a single value and stores "" for a
      // chain, whose leftmost hop is spoofable. This is its default, written
      // out to record the decision. The rate limiter keys on the same header.
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      requireEmailVerification: true,
      autoSignIn: false,
      resetPasswordTokenExpiresIn: RESET_PASSWORD_TOKEN_TTL_SECONDS,
      // A backstop: onPasswordReset already deleted every session.
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: createSendResetPassword({
        mailer: lockout.mailer,
        linkOrigin,
        logger,
      }),
      onPasswordReset: createOnPasswordReset({
        prisma,
        mailer: lockout.mailer,
        afterReset: async (data, request) => {
          await auditHooks.passwordReset(data, request);
          await lockoutHooks.passwordReset(data, request);
          analyticsHooks.passwordReset(data);
        },
      }),
      // `hash` stays unset so new hashes use Better Auth's default scrypt.
      password: { verify: verifyPassword },
      // A duplicate sign-up must look like a fresh one: Postgres issues UUID v7
      // ids and status defaults to ACTIVE, so the synthetic user does too.
      customSyntheticUser: ({ coreFields, additionalFields }) => ({
        ...coreFields,
        ...additionalFields,
        status: "ACTIVE",
        id: uuidv7(),
      }),
      // Better Auth has already answered with its generic duplicate response
      // and runs this in the background, so nothing here can change the
      // answer. An unverified account first loses its password, sessions,
      // passkeys and verify links (repeat-signup.ts, AUTH-T17), which leaves it
      // password-less, so the set-password link below goes to its mailbox.
      onExistingUserSignUp: async ({
        user,
      }: {
        user: { id: string; email: string; name: string };
      }) => {
        try {
          await reclaimUnverifiedAccount(prisma, { userId: user.id });
        } catch (error) {
          // The name only: the error can carry the address.
          logger.error("Failed to reclaim unverified account", {
            errorName: error instanceof Error ? error.name : "UnknownError",
          });
          return;
        }
        if (!onPasswordlessSignUp) return;
        try {
          const row = await prisma.user.findUnique({
            where: { id: user.id },
            select: { status: true },
          });
          if (
            row?.status !== "ACTIVE" ||
            (await hasPassword(prisma, user.id))
          ) {
            return;
          }
          await onPasswordlessSignUp(user);
        } catch (error) {
          // The name only: the error can carry the address.
          logger.error("Failed to send set-password link", {
            errorName: error instanceof Error ? error.name : "UnknownError",
          });
        }
      },
    },
    // Puts `status` on session.user. Clients can never set it.
    user: {
      additionalFields: {
        status: { type: "string", input: false, required: false },
      },
    },
    emailVerification: {
      expiresIn: VERIFICATION_TOKEN_TTL_SECONDS,
      sendOnSignUp: true,
      // Sending on every unverified sign-in would bypass the 3/h resend bucket
      // (red-team lever B18). The sign-in page offers a resend button instead.
      sendOnSignIn: false,
      // Verifying leaves exactly one session: the old ones are revoked first.
      autoSignInAfterVerification: true,
      // Ignores Better Auth's `url`: it points at the GET API endpoint, which
      // is disabled, and carries an unvalidated `callbackURL`. The link goes to
      // the scanner-safe /verify-email page instead. A send failure is logged
      // and swallowed, so sign-up never answers differently for a new address.
      sendVerificationEmail: async ({ user, token }) => {
        try {
          await lockout.mailer.sendEmail({
            to: user.email,
            template: "verify-email",
            data: {
              url: tokenLinkUrl(linkOrigin, "verify-email", token),
              expiresInMinutes: VERIFICATION_TOKEN_TTL_SECONDS / 60,
            },
          });
        } catch (error) {
          console.error("verification_email_failed", {
            errorName: error instanceof Error ? error.name : "UnknownError",
          });
        }
      },
      // Fires only on the plain verify path, before Better Auth creates its
      // auto-sign-in session, so it never revokes that session.
      beforeEmailVerification: async (user) => {
        await prisma.session.deleteMany({ where: { userId: user.id } });
      },
      afterEmailVerification: async (user, request) => {
        await auditHooks.emailVerified(user, request);
        analyticsHooks.emailVerified(user);
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // The body has no `email`, so the branch below never applied to it.
        if (ctx.path === CHANGE_PASSWORD_PATH) {
          return passwordChange.before(ctx, await getSessionFromCtx(ctx));
        }
        // Throws INVALID_NAME; the trimmed name replaces the one sent.
        const named = checkDisplayName(ctx.path, ctx.body);
        if (ctx.path === "/update-user") {
          return named ? { context: { body: named } } : undefined;
        }
        const parsed = credentialsBody.safeParse(ctx.body);
        if (!parsed.success) return;
        const normalized = normalizeEmail(parsed.data.email);

        if (
          ctx.path === "/sign-up/email" &&
          !isAllowedSignupEmail(normalized)
        ) {
          throw domainNotAllowed();
        }

        if (ctx.path === "/sign-in/email") {
          await lockoutHooks.beforeSignIn(ctx, normalized);
        }

        return {
          context: { body: { ...parsed.data, ...named, email: normalized } },
        };
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path === CHANGE_PASSWORD_PATH) {
          // On an endpoint error the session may not be on the context.
          await passwordChange.after(
            ctx,
            ctx.context.session ?? (await getSessionFromCtx(ctx)),
          );
        }
        await auditHooks.afterEndpoint(ctx);
        analyticsHooks.afterEndpoint(ctx);
        if (
          ctx.path === "/revoke-sessions" &&
          !isAPIError(ctx.context.returned)
        ) {
          // revoke-sessions deletes the current row too; expire its cookie.
          deleteSessionCookie(ctx);
        }
        if (ctx.path === "/sign-in/email") {
          await lockoutHooks.afterSignIn(ctx);
          await rehashAfterSignIn(ctx);
        }
        await securityNotices.afterEndpoint(ctx);
        if (ctx.path === "/list-sessions") {
          // Each raw token is a bearer credential for that session. SGAuth's
          // own session list never uses this endpoint (lib/sessions).
          const sessions = sessionList.safeParse(ctx.context.returned);
          if (!sessions.success) return;
          return ctx.json(
            sessions.data.map((session) => {
              const copy = { ...session };
              delete copy.token;
              return copy;
            }),
          );
        }
        if (ctx.path !== "/get-session") return;
        const parsed = sessionResult.safeParse(ctx.context.returned);
        if (!parsed.success) return;
        if (parsed.data.user.status === "ACTIVE") {
          // A second line behind the session-create refusal: it closes the
          // race where a session is created while a block commits (#406).
          const block = await findActiveBlockNotice(
            prisma,
            parsed.data.user.id,
          );
          if (!block) return;
          await prisma.session.deleteMany({
            where: { userId: parsed.data.user.id },
          });
          throw APIError.from("UNAUTHORIZED", AUTH_ERROR_CODES.ACCOUNT_BLOCKED);
        }
        await prisma.session.deleteMany({
          where: { userId: parsed.data.user.id },
        });
        throw APIError.from(
          "UNAUTHORIZED",
          AUTH_ERROR_CODES.ACCOUNT_DEACTIVATED,
        );
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // Backstop for any creation path.
          before: async (user, ctx) => {
            if (
              ctx?.path &&
              !ADMIN_USER_CREATION_PATHS.includes(ctx.path) &&
              !isAllowedSignupEmail(user.email)
            ) {
              throw domainNotAllowed();
            }
            return { data: { ...user, email: normalizeEmail(user.email) } };
          },
          after: async (user, ctx) => {
            await auditHooks.userCreated(user, ctx);
            analyticsHooks.userCreated(user, ctx);
          },
        },
        update: {
          after: async (user, ctx) => {
            await auditHooks.userUpdated(user, ctx);
            await securityNotices.userUpdated(user, ctx);
          },
        },
      },
      session: {
        create: {
          // Throws rather than returning false, which Better Auth turns into a
          // generic FAILED_TO_CREATE_SESSION.
          before: async (session) => {
            const user = await prisma.user.findUnique({
              where: { id: session.userId },
              select: { status: true },
            });
            if (user && user.status !== "ACTIVE") {
              throw APIError.from(
                "FORBIDDEN",
                AUTH_ERROR_CODES.ACCOUNT_DEACTIVATED,
              );
            }
            // Every sign-in method ends here, so this one check covers the
            // password, passkey, email code, second factor and the auto
            // sign-in after verification. The error body carries the text the
            // block screen shows.
            const block = await findActiveBlockNotice(prisma, session.userId);
            if (block) {
              throw new APIError("FORBIDDEN", {
                ...AUTH_ERROR_CODES.ACCOUNT_BLOCKED,
                block,
              });
            }
            return {
              data: {
                ...session,
                ...initialSessionWindow({
                  createdAt: session.createdAt,
                  expiresAt: session.expiresAt,
                }),
              },
            };
          },
          // Covers every login path, including auto sign-in after verification.
          after: async (session, ctx) => {
            // Request log lines for sign-in and sign-up carry the user id.
            setRequestUserId(session.userId);
            // A rotation, or the interim session of a sign-in that still owes
            // its second factor, is not a login.
            if (!(await auditHooks.isLoginSession(session, ctx))) return;
            await lockoutHooks.sessionCreated(session, ctx);
            try {
              await prisma.user.update({
                where: { id: session.userId },
                data: { lastLoginAt: new Date() },
              });
            } catch (error) {
              ctx?.context.logger.error("Failed to record lastLoginAt", error);
            }
            await auditHooks.sessionCreated(session, ctx);
            analyticsHooks.sessionCreated(session, ctx);
          },
        },
        delete: {
          after: auditHooks.sessionDeleted,
        },
      },
    },
  } satisfies BetterAuthOptions;
}

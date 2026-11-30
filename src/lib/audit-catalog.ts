import { z } from "zod";
import { positionKeySchema } from "./position-key";

// Pure on purpose: loads in Next, Vitest and the ops scripts under plain Node,
// where `server-only` throws. Runtime helpers live in audit.ts.

export const AUDIT_EVENT_TYPES = [
  "LOGIN_SUCCESS",
  "LOGIN_FAILED",
  "LOGOUT",
  "SESSION_REVOKED",
  "SESSIONS_REVOKED",
  "PASSWORD_RESET_REQUESTED",
  "PASSWORD_RESET",
  "PASSWORD_SET_REQUESTED",
  "PASSWORD_SET",
  "PASSWORD_CHANGED",
  "PASSWORD_CHANGE_FAILED",
  "PASSWORD_REHASHED",
  "EMAIL_VERIFIED",
  "EMAIL_CHANGE_REQUESTED",
  "EMAIL_CHANGED",
  "USER_CREATED",
  "USER_INVITED",
  "USER_UPDATED",
  "USER_DEACTIVATED",
  "USER_REACTIVATED",
  "USER_DELETED",
  "ADMIN_GRANTED",
  "ADMIN_REVOKED",
  "POSITION_CREATED",
  "POSITION_UPDATED",
  "POSITION_DELETED",
  "POSITION_ASSIGNED",
  "POSITION_UNASSIGNED",
  "PRODUCT_CREATED",
  "PRODUCT_UPDATED",
  "PRODUCT_DELETED",
  "PRODUCT_API_KEY_CREATED",
  "PRODUCT_API_KEY_REVOKED",
  "ACCESS_SUBMITTERS_UPDATED",
  "ACCESS_REQUEST_SUBMITTED",
  "PA_TRANSFER_INITIATED",
  "PA_TRANSFER_ACCEPTED",
  "PA_TRANSFER_CANCELLED",
  "PA_TRANSFER_COMPLETED",
  "PA_TRANSFER_EXPIRED",
  "PA_BOOTSTRAPPED",
  "BREAK_GLASS_PA_RECOVERY",
  "ACCOUNT_LOCKED",
  "ACCOUNT_UNLOCKED",
  "MFA_ENROLLED",
  "MFA_DISABLED",
  "MFA_RESET",
  "MFA_BACKUP_USED",
  "MFA_BACKUP_CODES_REGENERATED",
  "REAUTH_SUCCEEDED",
  "REAUTH_FAILED",
  "PASSKEY_ADDED",
  "PASSKEY_REMOVED",
  "SLACK_LINKED",
  "SLACK_UNLINKED",
  "SLACK_TOKEN_GRANTED",
  "SLACK_TOKEN_REVOKED",
  "SLACK_TOKEN_REVOKE_FAILED",
  "SLACK_TITLE_SET",
  "SLACK_TITLE_MISMATCH",
  "SLACK_MANDATE_BLOCKED",
  "BLOCK_CREATED",
  "BLOCK_LIFTED",
  "BLOCK_TYPE_CREATED",
  "BLOCK_TYPE_UPDATED",
  "BULK_IMPORT",
  "JWKS_ROTATED",
  "AUDIT_EXPORTED",
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

export const AUDIT_TARGET_TYPES = [
  "USER",
  "POSITION",
  "PRODUCT",
  "SESSION",
  "TRANSFER",
] as const;

export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

export const AUDIT_ACTOR_TYPES = ["USER", "SYSTEM", "BREAK_GLASS"] as const;

export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

export interface AuditActor {
  actorType: AuditActorType;
  actorUserId?: string | null;
}

interface AuditEventSpec {
  /** Required target type, or null for an event with no target. */
  targetType: AuditTargetType | null;
  /** Strict on purpose: the catalog is what keeps PII out of audit rows. */
  metadata: z.ZodType;
}

// An empty strict object means "no metadata". A ticket that needs metadata for
// its event widens the schema here, so every PII decision is made in one file.
const noMetadata = z.strictObject({});

const userTarget = { targetType: "USER", metadata: noMetadata } as const;
const transferTarget = {
  targetType: "TRANSFER",
  metadata: noMetadata,
} as const;
const noTarget = { targetType: null, metadata: noMetadata } as const;
const sessionTarget = { targetType: "SESSION", metadata: noMetadata } as const;

/** Why a stored Slack user token was deleted and revoked. */
export const SLACK_TOKEN_REASONS = [
  "withdrawn",
  "unlinked",
  "relinked",
  "deactivated",
  "deleted",
  "revoked_at_slack",
  "retired",
] as const;

export type SlackTokenReason = (typeof SLACK_TOKEN_REASONS)[number];

const slackTokenReason = z.enum(SLACK_TOKEN_REASONS);

const positionOnUser = {
  targetType: "USER",
  metadata: z.strictObject({ positionId: z.string().min(1) }),
} as const;

// Position metadata holds position fields only. User ids are the one piece of
// person data, and only in POSITION_DELETED's holderIds (as in positionOnUser).
// Manager and report ids are position ids, not person data.
const positionSnapshot = z.strictObject({
  key: z.string(),
  name: z.string(),
  category: z.string().nullable(),
  description: z.string().nullable(),
  isLeadership: z.boolean(),
  managerPositionId: z.uuid().nullable(),
});

const positionChanges = z.strictObject({
  name: z.string().optional(),
  category: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  isLeadership: z.boolean().optional(),
  managerPositionId: z.uuid().nullable().optional(),
});

/** The product fields an update can change. `slug` is immutable and absent. */
export const PRODUCT_AUDIT_FIELDS = [
  "name",
  "description",
  "baseUrl",
  "iconUrl",
  "isActive",
  "sortOrder",
  "visibility",
  "visibleToPositionKeys",
  "loginRedirectPath",
] as const;

export type ProductAuditField = (typeof PRODUCT_AUDIT_FIELDS)[number];

// Slugs and field names are not PII, and the slug keeps the history readable
// after a delete. Values are recorded for the routing fields only (below);
// every other field is recorded by name.
const productSlugMetadata = z.strictObject({ slug: z.string().min(2).max(64) });

/**
 * The product fields whose values the audit keeps (BT14): `baseUrl` feeds the
 * trusted origins and the redirect allowlist, and `isActive` turns that on and
 * off. None of them is PII.
 */
export const PRODUCT_ROUTING_FIELDS = [
  "baseUrl",
  "isActive",
  "loginRedirectPath",
] as const;

const productRouting = z.strictObject({
  baseUrl: z.string().max(2048).optional(),
  isActive: z.boolean().optional(),
  loginRedirectPath: z.string().max(2048).nullable().optional(),
});

const productUpdatedMetadata = productSlugMetadata
  .extend({
    fields: z.array(z.enum(PRODUCT_AUDIT_FIELDS)).min(1),
    // Present when a routing field changed, naming the same fields.
    before: productRouting.optional(),
    after: productRouting.optional(),
  })
  .refine(
    ({ before, after }) =>
      Object.keys(before ?? {})
        .sort()
        .join() ===
      Object.keys(after ?? {})
        .sort()
        .join(),
    { message: "before and after must name the same fields" },
  );

const productApiKeyMetadata = productSlugMetadata.extend({
  keyId: z.uuid(),
  prefix: z.string().regex(/^[a-z0-9]{12}$/),
});

// The position keys allowed to submit access requests (#340). Keys are not PII.
const submitterKeyList = z.array(positionKeySchema).max(50);

const accessSubmittersMetadata = z
  .strictObject({ before: submitterKeyList, after: submitterKeyList })
  .refine(
    ({ before, after }) =>
      before.length !== after.length ||
      !before.every((key) => after.includes(key)),
    { message: "an update must change the list" },
  );

const hasChange = (changes: Record<string, unknown>) =>
  Object.keys(changes).length > 0;

const positionUpdatedMetadata = z
  .strictObject({ before: positionChanges, after: positionChanges })
  .refine(({ after }) => hasChange(after), {
    message: "a position update must change at least one field",
  })
  .refine(
    ({ before, after }) =>
      Object.keys(before).sort().join() === Object.keys(after).sort().join(),
    { message: "before and after must name the same fields" },
  );

/**
 * Why a Primary Admin transfer was cancelled. The last two are written only by
 * the scheduled job; the rest come from a person.
 */
export const TRANSFER_CANCEL_REASONS = [
  "cancelled",
  "declined",
  "recipient_ineligible",
  "sender_not_primary_admin",
] as const;

export type TransferCancelReason = (typeof TRANSFER_CANCEL_REASONS)[number];

/**
 * Why an emailed-code sign-in failed: a wrong, expired or spent code, or the
 * refusal rule that applied (email-otp-policy.ts). Rule names only, never an
 * address or a code.
 */
export const OTP_LOGIN_FAILED_REASONS = [
  "OTP_INVALID",
  "OTP_NO_ACCOUNT",
  "OTP_INACTIVE",
  "OTP_UNVERIFIED",
  "OTP_ADMIN",
  "OTP_MFA",
  "OTP_LOCKED",
] as const;

const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);
const count = z.number().int().nonnegative();
const emailAddress = z.string().min(3).max(320);

const breakGlassOperator = z.string().trim().min(1).max(100);
const breakGlassReason = z.string().trim().min(10).max(500);

export const AUDIT_CATALOG = {
  LOGIN_SUCCESS: {
    targetType: "USER",
    metadata: z.strictObject({
      method: z.enum([
        "password",
        "email_verification",
        "totp",
        "backup_code",
        "email_otp",
        "passkey",
        "other",
      ]),
    }),
  },
  LOGIN_FAILED: {
    targetType: "USER",
    metadata: z.strictObject({
      reason: z.enum([
        "INVALID_EMAIL_OR_PASSWORD",
        "EMAIL_NOT_VERIFIED",
        "ACCOUNT_DEACTIVATED",
        "ACCOUNT_LOCKED",
        "ACCOUNT_BLOCKED",
        "INVALID_TWO_FACTOR_CODE",
        ...OTP_LOGIN_FAILED_REASONS,
        "OTHER",
      ]),
      // Set on an emailed-code sign-in only; the password path omits it.
      method: z.literal("email_otp").optional(),
    }),
  },
  LOGOUT: sessionTarget,
  // An admin revoking one of another user's sessions names that user, so the
  // user's timeline can find the row. The user's own revoke leaves it out.
  SESSION_REVOKED: {
    targetType: "SESSION",
    metadata: z.strictObject({ userId: z.uuid().optional() }),
  },
  SESSIONS_REVOKED: {
    targetType: "USER",
    metadata: z.strictObject({ scope: z.enum(["all", "others"]) }),
  },
  PASSWORD_RESET_REQUESTED: userTarget,
  PASSWORD_RESET: userTarget,
  // A set-password link was issued (AUTH-T22). Written only when a token is
  // actually issued, so an unknown or password-holding address leaves no row.
  PASSWORD_SET_REQUESTED: {
    targetType: "USER",
    metadata: z.strictObject({
      via: z.enum(["sign_in", "sign_up", "link_request"]),
    }),
  },
  // A password-less account set its first password through the emailed link.
  PASSWORD_SET: userTarget,
  PASSWORD_CHANGED: {
    targetType: "USER",
    metadata: z.strictObject({ revokedOtherSessions: z.boolean() }),
  },
  // A wrong current password at change-password, or a refusal while locked.
  PASSWORD_CHANGE_FAILED: {
    targetType: "USER",
    metadata: z.strictObject({
      reason: z.enum(["INVALID_CURRENT_PASSWORD", "ACCOUNT_LOCKED"]),
    }),
  },
  PASSWORD_REHASHED: userTarget,
  EMAIL_VERIFIED: userTarget,
  // An admin asked to change a user's email (AUTH-T24). Both addresses are PII,
  // so they are listed in AUDIT_PII_METADATA_FIELDS and the tombstone scrubs them.
  EMAIL_CHANGE_REQUESTED: {
    targetType: "USER",
    metadata: z.strictObject({
      requestId: z.string().min(1),
      fromEmail: emailAddress,
      toEmail: emailAddress,
      // Set when this request replaced a still-open one.
      supersededRequestId: z.string().min(1).optional(),
    }),
  },
  // The new mailbox confirmed. Written with a SYSTEM actor: the token holder has
  // no session, and `requestedById` names the admin.
  EMAIL_CHANGED: {
    targetType: "USER",
    metadata: z.strictObject({
      requestId: z.string().min(1),
      requestedById: z.string().min(1),
      fromEmail: emailAddress,
      toEmail: emailAddress,
      legacyEmail: z.strictObject({ from: z.boolean(), to: z.boolean() }),
      sessionsRevoked: count,
    }),
  },
  USER_CREATED: {
    targetType: "USER",
    metadata: z.strictObject({
      source: z.enum([
        "self_signup",
        "admin",
        "bulk_import",
        "system",
        // Aplio's server, through POST /api/provision/aplio/users.
        "aplio_dual_write",
      ]),
      // Set by the admin create endpoint only: whether an invite was issued.
      invited: z.boolean().optional(),
    }),
  },
  USER_INVITED: userTarget,
  // An admin edited a profile. Field names only, never the values (PII).
  USER_UPDATED: {
    targetType: "USER",
    metadata: z.strictObject({
      fields: z
        .array(z.enum(["name", "preferredName"]))
        .min(1)
        .max(2),
    }),
  },
  USER_DEACTIVATED: {
    targetType: "USER",
    metadata: z.strictObject({ revokedSessions: z.int().min(0) }),
  },
  USER_REACTIVATED: userTarget,
  // The tombstone (docs/DATA_HANDLING.md). `removedPositionIds` stands in for
  // one POSITION_UNASSIGNED per position, so a delete writes a single row.
  // `reason` names the rule that fired: an admin, or a retention rule (#90).
  USER_DELETED: {
    targetType: "USER",
    metadata: z.strictObject({
      reason: z.enum([
        "admin",
        "deactivated_30d",
        "inactive_12mo",
        "unverified_7d",
      ]),
      removedPositionIds: z.array(z.string().min(1)).max(50),
    }),
  },
  ADMIN_GRANTED: userTarget,
  ADMIN_REVOKED: userTarget,
  POSITION_CREATED: {
    targetType: "POSITION",
    metadata: z.strictObject({ after: positionSnapshot }),
  },
  POSITION_UPDATED: {
    targetType: "POSITION",
    metadata: positionUpdatedMetadata,
  },
  POSITION_DELETED: {
    targetType: "POSITION",
    metadata: z.strictObject({
      before: positionSnapshot,
      after: z.strictObject({ deletedAt: z.iso.datetime() }),
      holderIds: z.array(z.uuid()),
      // Positions that reported to this one and lost their manager with it.
      reportIds: z.array(z.uuid()),
    }),
  },
  // Target the user so the user timeline can use the (targetType, targetId,
  // createdAt) index. Position-side history reads metadata.positionId.
  POSITION_ASSIGNED: positionOnUser,
  POSITION_UNASSIGNED: positionOnUser,
  PRODUCT_CREATED: {
    targetType: "PRODUCT",
    metadata: productSlugMetadata.extend({ after: productRouting.optional() }),
  },
  PRODUCT_UPDATED: { targetType: "PRODUCT", metadata: productUpdatedMetadata },
  PRODUCT_DELETED: {
    targetType: "PRODUCT",
    metadata: productSlugMetadata.extend({ before: productRouting.optional() }),
  },
  // A product API key (#312). The key id and its public prefix, never the key.
  PRODUCT_API_KEY_CREATED: {
    targetType: "PRODUCT",
    metadata: productApiKeyMetadata,
  },
  PRODUCT_API_KEY_REVOKED: {
    targetType: "PRODUCT",
    metadata: productApiKeyMetadata,
  },
  // The list is global, so the event has no target.
  ACCESS_SUBMITTERS_UPDATED: {
    targetType: null,
    metadata: accessSubmittersMetadata,
  },
  // The target is the requester, so the user timeline finds it. The product and
  // access text stay on the AccessRequest row, never in an audit row, so there
  // is no AUDIT_PII_METADATA_FIELDS entry.
  ACCESS_REQUEST_SUBMITTED: {
    targetType: "USER",
    metadata: z.strictObject({
      accessRequestId: z.uuid(),
      positionKey: positionKeySchema,
    }),
  },
  PA_TRANSFER_INITIATED: transferTarget,
  PA_TRANSFER_ACCEPTED: transferTarget,
  // `via` says which door the cancel came through. The transfer row already
  // holds both parties, so no name or address is recorded here.
  PA_TRANSFER_CANCELLED: {
    targetType: "TRANSFER",
    metadata: z.strictObject({
      reason: z.enum(TRANSFER_CANCEL_REASONS),
      via: z.enum(["in_app", "email_link", "system"]),
    }),
  },
  PA_TRANSFER_COMPLETED: transferTarget,
  PA_TRANSFER_EXPIRED: transferTarget,
  // The one-time promotion of the first Primary Admin
  // (scripts/bootstrap-primary-admin.ts). Targets the promoted user.
  PA_BOOTSTRAPPED: {
    targetType: "USER",
    metadata: z.strictObject({ sessionsRevoked: z.int().min(0) }),
  },
  // Both modes of scripts/recover-primary-admin.ts share one type, told apart
  // by `mode`, so a single alert on this type covers MFA resets too.
  BREAK_GLASS_PA_RECOVERY: {
    targetType: "USER",
    metadata: z.discriminatedUnion("mode", [
      z.strictObject({
        mode: z.literal("transfer"),
        operator: breakGlassOperator,
        reason: breakGlassReason,
        previousPrimaryAdminId: z.string().min(1).nullable(),
        previousAdminRevoked: z.boolean(),
        cancelledTransferId: z.string().min(1).optional(),
        sessionsRevoked: z.int().min(0),
      }),
      z.strictObject({
        mode: z.literal("reset_mfa"),
        operator: breakGlassOperator,
        reason: breakGlassReason,
        sessionsRevoked: z.int().min(0),
      }),
    ]),
  },
  // Written when a failure takes the lock (docs/LOCKOUT.md). Numbers only, so
  // the row carries no address.
  ACCOUNT_LOCKED: {
    targetType: "USER",
    metadata: z.strictObject({
      lockLevel: z.int().min(1),
      durationMinutes: z.int().positive(),
    }),
  },
  // `admin` is reserved for the admin unlock endpoint.
  ACCOUNT_UNLOCKED: {
    targetType: "USER",
    metadata: z.strictObject({
      method: z.enum(["email_link", "password_reset", "admin"]),
    }),
  },
  MFA_ENROLLED: userTarget,
  MFA_DISABLED: userTarget,
  // An admin reset another user's MFA. Apart from MFA_DISABLED, which is the
  // user's own, so an alert can watch admin resets alone.
  MFA_RESET: userTarget,
  MFA_BACKUP_USED: userTarget,
  MFA_BACKUP_CODES_REGENERATED: userTarget,
  // Re-authentication for a sensitive action. `method` names the factors that
  // were checked; `reason` never says which one was wrong.
  REAUTH_SUCCEEDED: {
    targetType: "USER",
    metadata: z.strictObject({
      method: z.enum(["password", "password_totp", "password_backup_code"]),
    }),
  },
  REAUTH_FAILED: {
    targetType: "USER",
    metadata: z.strictObject({
      reason: z.enum(["INVALID_CREDENTIALS", "ACCOUNT_LOCKED"]),
    }),
  },
  // A passkey id is an opaque UUID, not PII. A passkey the database trigger
  // removes on deactivation writes no PASSKEY_REMOVED: the deactivating code's
  // USER_DEACTIVATED / USER_DELETED event covers it.
  PASSKEY_ADDED: {
    targetType: "USER",
    metadata: z.strictObject({ passkeyId: z.string().min(1) }),
  },
  PASSKEY_REMOVED: {
    targetType: "USER",
    metadata: z.strictObject({ passkeyId: z.string().min(1) }),
  },
  // A Slack account linked to the target (#313). The Slack user id ties the
  // person to their Slack account, so the tombstone scrubs it
  // (AUDIT_PII_METADATA_FIELDS). `productSlug` is the product whose link token
  // was used; `replaced` says an earlier link was overwritten.
  SLACK_LINKED: {
    targetType: "USER",
    metadata: z.strictObject({
      via: z.enum(["slack_command", "slack_openid", "slack_oauth"]),
      slackTeamId: z.string().min(1).max(32),
      slackUserId: z.string().min(1).max(32),
      productSlug: z.string().min(2).max(64).optional(),
      replaced: z.boolean(),
    }),
  },
  // The user removed their own Slack link from the account page.
  SLACK_UNLINKED: {
    targetType: "USER",
    metadata: z.strictObject({
      slackTeamId: z.string().min(1).max(32),
      slackUserId: z.string().min(1).max(32),
    }),
  },
  // The five Slack token and title types below were retired by #390 and are
  // never written again, except by the token retirement. They stay so existing
  // rows keep their label and filter, and so the tombstone keeps scrubbing
  // SLACK_TOKEN_GRANTED.slackUserId.
  //
  // The user let SGAuth edit their Slack profile (#358). Never carries the
  // token or any part of it; `replaced` says an earlier grant was overwritten.
  SLACK_TOKEN_GRANTED: {
    targetType: "USER",
    metadata: z.strictObject({
      slackTeamId: z.string().min(1).max(32),
      slackUserId: z.string().min(1).max(32),
      scopes: z.array(z.string().min(1).max(64)).max(16),
      replaced: z.boolean(),
    }),
  },
  // The stored token was deleted. `reason` is the path that ended the grant.
  SLACK_TOKEN_REVOKED: {
    targetType: "USER",
    metadata: z.strictObject({
      reason: slackTokenReason,
      slackTeamId: z.string().min(1).max(32),
    }),
  },
  // Slack's auth.revoke failed after the row was deleted, so a live token may
  // remain at Slack. `slackError` is Slack's error code, or `network`.
  SLACK_TOKEN_REVOKE_FAILED: {
    targetType: "USER",
    metadata: z.strictObject({
      reason: slackTokenReason,
      slackError: z.string().min(1).max(64),
    }),
  },
  // The title sync wrote the leadership title to the target's Slack profile and
  // the read-back matched (#359). `title` is the value sent, built from position
  // names, which are not PII (positionSnapshot). What Slack returned is never
  // stored: it may be text the person typed.
  SLACK_TITLE_SET: {
    targetType: "USER",
    metadata: z.strictObject({
      slackTeamId: z.string().min(1).max(32),
      title: z.string().max(300),
    }),
  },
  // Slack accepted the write but the read-back differed, so the person is not
  // counted as synced. The flags say which of Title and the leadership field
  // came back as sent.
  SLACK_TITLE_MISMATCH: {
    targetType: "USER",
    metadata: z.strictObject({
      slackTeamId: z.string().min(1).max(32),
      title: z.string().max(300),
      titleMatched: z.boolean(),
      fieldMatched: z.boolean(),
    }),
  },
  // A leadership holder without a linked Slack account was refused by the mandate
  // (#361). `surface` is the endpoint that refused. Written best-effort, at most
  // one per user per day (src/lib/slack/mandate.ts). No PII.
  SLACK_MANDATE_BLOCKED: {
    targetType: "USER",
    metadata: z.strictObject({ surface: z.enum(["session", "token"]) }),
  },
  // An admin blocked an account (#406). Ids and a count only: the reason and
  // next-steps text is free text that may hold PII, so it stays on the
  // AccountBlock row, which the tombstone deletes.
  BLOCK_CREATED: {
    targetType: "USER",
    metadata: z.strictObject({
      blockId: z.uuid(),
      blockTypeId: z.uuid().nullable(),
      revokedSessions: count,
    }),
  },
  BLOCK_LIFTED: {
    targetType: "USER",
    metadata: z.strictObject({ blockId: z.uuid() }),
  },
  // Block type admin. The names are admin config, not PII; the default text is
  // not recorded.
  BLOCK_TYPE_CREATED: {
    targetType: null,
    metadata: z.strictObject({
      blockTypeId: z.uuid(),
      name: z.string().min(1).max(80),
    }),
  },
  BLOCK_TYPE_UPDATED: {
    targetType: null,
    metadata: z.strictObject({
      blockTypeId: z.uuid(),
      name: z.string().min(1).max(80),
      fields: z
        .array(
          z.enum(["name", "defaultReason", "defaultNextSteps", "disabled"]),
        )
        .min(1),
      disabled: z.boolean().optional(),
    }),
  },
  // One per `--apply` of scripts/import-users.ts and scripts/import-aplio-users.ts,
  // and one per admin CSV import.
  // Counts and checksums only: no address, name, position key or hash. A later
  // import source adds a member keyed on `source`.
  BULK_IMPORT: {
    targetType: null,
    metadata: z.discriminatedUnion("source", [
      z.strictObject({
        source: z.literal("chambers"),
        exportSource: z.enum(["chambers-neon", "supabase"]),
        sourceSha256: sha256Hex,
        mappingSha256: sha256Hex,
        replacementsSha256: sha256Hex.nullable(),
        created: count,
        merged: count,
        unchanged: count,
        skipped: count,
        emailsReplaced: count,
        positionsAssigned: count,
      }),
      z.strictObject({
        source: z.literal("aplio"),
        sourceSha256: sha256Hex,
        created: count,
        merged: count,
        duplicateInSource: count,
        skipped: count,
        legacyEmails: count,
        aplioAdmins: count,
      }),
      // scripts/import-slack-links.ts (#315). Counts only, no Slack ids.
      z.strictObject({
        source: z.literal("slack_links"),
        sourceSha256: sha256Hex,
        slackTeamId: z.string().min(1).max(32),
        linked: count,
        unchanged: count,
        conflicts: count,
        missingUsers: count,
      }),
      z.strictObject({
        source: z.literal("csv"),
        rows: count,
        created: count,
        updated: count,
        unchanged: count,
        skipped: count,
        positionsAssigned: count,
        skipInvalid: z.boolean(),
        sendInvites: z.boolean(),
      }),
    ]),
  },
  JWKS_ROTATED: noTarget,
  // An admin downloaded the audit log as CSV. No filter values: a user filter
  // is an email address, and the catalog keeps PII out of audit rows.
  AUDIT_EXPORTED: noTarget,
} as const satisfies { [K in AuditEventType]: AuditEventSpec };

/**
 * The metadata keys that hold personal data, by event type. The tombstone
 * removes them from every row that targets the deleted user. An event that
 * carries PII in `metadata` must be listed here, and nowhere else.
 */
export const AUDIT_PII_METADATA_FIELDS = {
  EMAIL_CHANGE_REQUESTED: ["fromEmail", "toEmail"],
  EMAIL_CHANGED: ["fromEmail", "toEmail"],
  SLACK_LINKED: ["slackUserId"],
  SLACK_UNLINKED: ["slackUserId"],
  SLACK_TOKEN_GRANTED: ["slackUserId"],
} as const satisfies Partial<Record<AuditEventType, readonly string[]>>;

export type AuditMetadata<T extends AuditEventType> = z.input<
  (typeof AUDIT_CATALOG)[T]["metadata"]
>;

const USER_AGENT_MAX_LENGTH = 512;

export const ipSchema = z.union([z.ipv4(), z.ipv6()]);

// Mirrors the AuditEvent_actor_consistent and AuditEvent_target_pair CHECKs so
// a caller gets a ZodError before the database is involved. The per-type
// target and metadata rules live only here: the table has no CHECK on `type`.
export const auditEventInputSchema = z
  .object({
    type: z.enum(AUDIT_EVENT_TYPES),
    actorType: z.enum(AUDIT_ACTOR_TYPES),
    actorUserId: z.string().min(1).nullish(),
    targetType: z.enum(AUDIT_TARGET_TYPES).nullish(),
    targetId: z.string().min(1).nullish(),
    metadata: z.record(z.string(), z.json()).default({}),
    ip: ipSchema.nullish(),
    userAgent: z
      .string()
      .nullish()
      .transform((value) => value?.slice(0, USER_AGENT_MAX_LENGTH)),
  })
  .refine(
    (event) => (event.actorType === "USER") === Boolean(event.actorUserId),
    {
      message:
        "actorUserId is required for USER actors and forbidden otherwise",
      path: ["actorUserId"],
    },
  )
  .refine((event) => Boolean(event.targetType) === Boolean(event.targetId), {
    message: "targetType and targetId must be set together",
    path: ["targetId"],
  })
  .superRefine((event, ctx) => {
    const spec: AuditEventSpec = AUDIT_CATALOG[event.type];

    if (event.targetType && event.targetType !== spec.targetType) {
      ctx.addIssue({
        code: "custom",
        message: `${event.type} targets ${spec.targetType ?? "nothing"}, not ${event.targetType}`,
        path: ["targetType"],
      });
    }

    const metadata = spec.metadata.safeParse(event.metadata);
    if (!metadata.success) {
      for (const issue of metadata.error.issues) {
        ctx.addIssue({
          code: "custom",
          message: issue.message,
          path: ["metadata", ...issue.path],
        });
      }
    }

    if (
      (event.actorType === "BREAK_GLASS") !==
      (event.type === "BREAK_GLASS_PA_RECOVERY")
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          "the BREAK_GLASS actor is for BREAK_GLASS_PA_RECOVERY and nothing else",
        path: ["actorType"],
      });
    }
  });

export type AuditEventInput = z.output<typeof auditEventInputSchema>;

export function parseAuditEvent(input: unknown): AuditEventInput {
  return auditEventInputSchema.parse(input);
}

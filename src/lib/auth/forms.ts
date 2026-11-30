import { z } from "zod";
import { profileInputSchema } from "@/lib/account/profile";
import { BLOCK_TEXT_MAX, type BlockNotice } from "@/lib/account-blocks/schemas";
import {
  AUTH_ERROR_CODES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  isAllowedSignupEmail,
  passwordSchema,
} from "@/lib/auth/policy";

// Client-safe: zod and policy constants only. Page copy and error mapping live
// here so the enumeration rules are tested in one place.

export const AUTH_COPY = {
  wordmark: "Northeastern SGA",
  brandLine: "One SGA account signs you in to every SGA tool.",
  noScript: "Turn on JavaScript to use this page.",
  unexpected: "Something went wrong. Try again in a moment.",
  invalidEmail: "Enter a valid email address.",

  emailStepRateLimited:
    "Too many sign-in attempts. Wait a few minutes and try again.",
  firstSignInHint:
    "First time signing in? If your account doesn't have a password yet, we've emailed you a link to set one.",
  signInInvalid: "Incorrect email or password.",
  signInUnverified:
    "Verify your email before signing in. Check your inbox for the link we sent when you signed up.",
  signInDeactivated: AUTH_ERROR_CODES.ACCOUNT_DEACTIVATED.message,
  signInBlocked: AUTH_ERROR_CODES.ACCOUNT_BLOCKED.message,
  blockedTitle: "Your account is blocked",
  blockedDescription:
    "An SGA admin has blocked this account, so you can't sign in or use SGA tools.",
  blockedReason: "Reason",
  blockedNextSteps: "What to do next",
  blockedBack: "Back to sign in",
  signInRateLimited: "Too many sign-in attempts. Wait a minute and try again.",

  totpTitle: "Enter your authentication code",
  totpDescription:
    "Open your authenticator app and enter the 6-digit code for your SGA account.",
  totpLabel: "6-digit code",
  totpInvalid:
    "That code didn't work. Check your authenticator app and try again.",
  useBackupCode: "Use a backup code instead",
  backupTitle: "Enter a backup code",
  backupDescription:
    "Use one of the backup codes you saved when you turned on two-factor authentication. Each code works once.",
  backupLabel: "Backup code",
  backupFormat: "Backup codes look like abcde-12345.",
  backupInvalid: "That backup code didn't work. Check it, or try another one.",
  useAuthenticator: "Use your authenticator app instead",
  signInAgain: "Sign in again",
  secondFactorExpiredTitle: "Sign in again",
  secondFactorExpired:
    "Your sign-in timed out. Enter your email and password again to continue.",
  secondFactorTooMany:
    "Too many incorrect codes. Enter your email and password again to get a new chance.",
  secondFactorLockedTitle: "Try again later",
  secondFactorLocked:
    "Too many incorrect codes. Wait 15 minutes, then sign in again.",

  signUpRateLimited:
    "Too many sign-up attempts from this network. Try again later.",
  passwordTooShort: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
  passwordTooLong: `Use ${PASSWORD_MAX_LENGTH} characters or fewer.`,

  forgotRateLimited: "Too many reset requests. Try again later.",

  resendSent: "If this address still needs verifying, we've sent a new link.",
  resendRateLimited:
    "You've asked for several links in the last hour. Try again later.",

  codeInvalid: "That code didn't work. Check it, or send a new code.",
  codeUnavailable:
    "Email codes are unavailable right now. Sign in with your password, or reset it.",

  lengthShort: `At least ${PASSWORD_MIN_LENGTH} characters`,
  lengthOk: "Length looks good",
  lengthLong: `${PASSWORD_MAX_LENGTH} characters at most`,
} as const;

// ---- Schemas ---------------------------------------------------------------

const emailField = z.string().trim().pipe(z.email().max(320));

export const emailStepSchema = z.object({ email: emailField });

export const signInSchema = z.object({
  // No minimum: an older or imported password must still reach the server.
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

export const signUpSchema = z.object({
  // The profile form's rule, which the server enforces too (display-name.ts).
  name: profileInputSchema.shape.name,
  email: emailField.refine(isAllowedSignupEmail, {
    message: AUTH_ERROR_CODES.EMAIL_DOMAIN_NOT_ALLOWED.message,
  }),
  password: passwordSchema,
});

export const forgotPasswordSchema = z.object({ email: emailField });

// The emailed sign-in code (docs/runbooks/email-otp.md).
export const EMAIL_CODE_LENGTH = 6;

export const emailCodeRequestSchema = z.object({ email: emailField });

export const emailCodeVerifySchema = z.object({
  email: emailField,
  otp: z.string().regex(/^\d{6}$/),
});

export type EmailCodeRequestValues = z.infer<typeof emailCodeRequestSchema>;
export type EmailCodeVerifyValues = z.infer<typeof emailCodeVerifySchema>;

export type EmailStepValues = z.infer<typeof emailStepSchema>;
export type SignInValues = z.infer<typeof signInSchema>;
export type SignUpValues = z.infer<typeof signUpSchema>;
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

export type PasswordLengthState = "short" | "ok" | "long";

export function passwordLengthState(length: number): PasswordLengthState {
  if (length < PASSWORD_MIN_LENGTH) return "short";
  if (length > PASSWORD_MAX_LENGTH) return "long";
  return "ok";
}

export function passwordLengthMessage(state: PasswordLengthState): string {
  switch (state) {
    case "short":
      return AUTH_COPY.lengthShort;
    case "ok":
      return AUTH_COPY.lengthOk;
    case "long":
      return AUTH_COPY.lengthLong;
  }
}

// ---- Error mapping ---------------------------------------------------------

/** The shape Better Auth's client returns for a failed call. */
export interface AuthClientError {
  status: number;
  code?: string;
  message?: string;
}

export type EmailStepOutcome =
  | { kind: "password"; hint: boolean }
  | { kind: "field-error"; message: string }
  | { kind: "rate-limited" };

// Only a 200 shows the hint; any other status still reaches the password step.
export function mapEmailStepResponse({
  status,
  body,
}: {
  status: number;
  body?: unknown;
}): EmailStepOutcome {
  if (status === 200) return { kind: "password", hint: true };
  if (status === 400) {
    const message =
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string" &&
      body.message !== ""
        ? body.message
        : AUTH_COPY.invalidEmail;
    return { kind: "field-error", message };
  }
  if (status === 429) return { kind: "rate-limited" };
  return { kind: "password", hint: false };
}

const blockedBody = z.looseObject({
  code: z.literal(AUTH_ERROR_CODES.ACCOUNT_BLOCKED.code),
  block: z.looseObject({
    reason: z.string().max(BLOCK_TEXT_MAX),
    nextSteps: z.string().max(BLOCK_TEXT_MAX),
  }),
});

/**
 * The admin's text from an ACCOUNT_BLOCKED answer, or null for any other
 * answer. Better Auth's client spreads the error body into its error object, so
 * the same parse reads a client error and a raw response body.
 */
export function blockedNotice(body: unknown): BlockNotice | null {
  const parsed = blockedBody.safeParse(body);
  if (!parsed.success) return null;
  const { reason, nextSteps } = parsed.data.block;
  return { reason, nextSteps };
}

/**
 * What the block screen shows when the answer was ACCOUNT_BLOCKED but its text
 * did not arrive, so the person still learns the account is blocked.
 */
export const BLOCKED_FALLBACK_NOTICE: BlockNotice = {
  reason: AUTH_ERROR_CODES.ACCOUNT_BLOCKED.message,
  nextSteps: "Contact an SGA admin if you think this is a mistake.",
};

export type SignInState =
  | "invalid"
  | "unverified"
  | "deactivated"
  | "blocked"
  | "rate-limited"
  | "unexpected";

export function mapSignInError(error: AuthClientError): SignInState {
  if (error.code === "INVALID_EMAIL_OR_PASSWORD") return "invalid";
  if (error.code === "EMAIL_NOT_VERIFIED") return "unverified";
  if (error.code === AUTH_ERROR_CODES.ACCOUNT_DEACTIVATED.code) {
    return "deactivated";
  }
  if (error.code === AUTH_ERROR_CODES.ACCOUNT_BLOCKED.code) return "blocked";
  if (error.status === 429) return "rate-limited";
  // Unknown email, wrong password, password-less and locked accounts all come
  // back as the same 401: never tell them apart.
  if (error.status === 401) return "invalid";
  return "unexpected";
}

export function signInMessage(state: SignInState): string {
  switch (state) {
    case "invalid":
      return AUTH_COPY.signInInvalid;
    case "unverified":
      return AUTH_COPY.signInUnverified;
    case "deactivated":
      return AUTH_COPY.signInDeactivated;
    case "blocked":
      return AUTH_COPY.signInBlocked;
    case "rate-limited":
      return AUTH_COPY.signInRateLimited;
    case "unexpected":
      return AUTH_COPY.unexpected;
  }
}

// ---- Second factor ---------------------------------------------------------

export type SecondFactorMode = "totp" | "backup";

export type SecondFactorState =
  | "invalid"
  | "rate-limited"
  | "expired"
  | "too-many"
  | "locked"
  | "blocked"
  | "unexpected";

export type TerminalSecondFactorState = Extract<
  SecondFactorState,
  "expired" | "too-many" | "locked"
>;

/** Generated codes look like `aB3dE-fG9hJ`; case and hyphen reach the server. */
const BACKUP_CODE_PATTERN = /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/;

/** Strips whitespace, keeps case, and restores a hyphen typed without one. */
export function normalizeBackupCodeInput(raw: string): string {
  const code = raw.replace(/\s/g, "");
  return /^[A-Za-z0-9]{10}$/.test(code)
    ? `${code.slice(0, 5)}-${code.slice(5)}`
    : code;
}

export const backupCodeFormSchema = z.object({
  code: z
    .string()
    .refine((raw) => BACKUP_CODE_PATTERN.test(normalizeBackupCodeInput(raw)), {
      message: AUTH_COPY.backupFormat,
    }),
});

export function mapSecondFactorError(
  error: AuthClientError,
): SecondFactorState {
  if (error.code === "INVALID_TWO_FACTOR_COOKIE") return "expired";
  if (error.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE") return "too-many";
  if (error.code === AUTH_ERROR_CODES.ACCOUNT_BLOCKED.code) return "blocked";
  // Before the 429 check: the lock answers 429 too.
  if (error.code === "ACCOUNT_TEMPORARILY_LOCKED") return "locked";
  if (error.code === "INVALID_CODE") return "invalid";
  if (error.status === 429) return "rate-limited";
  if (error.status === 401) return "invalid";
  return "unexpected";
}

export function secondFactorMessage(
  state: SecondFactorState,
  mode: SecondFactorMode,
): string {
  switch (state) {
    case "invalid":
      return mode === "totp" ? AUTH_COPY.totpInvalid : AUTH_COPY.backupInvalid;
    case "rate-limited":
      return AUTH_COPY.signInRateLimited;
    case "expired":
      return AUTH_COPY.secondFactorExpired;
    case "too-many":
      return AUTH_COPY.secondFactorTooMany;
    case "locked":
      return AUTH_COPY.secondFactorLocked;
    case "blocked":
      return AUTH_COPY.signInBlocked;
    case "unexpected":
      return AUTH_COPY.unexpected;
  }
}

/** States that end the challenge: the form is replaced, not shown again. */
export function isTerminalSecondFactorState(
  state: SecondFactorState,
): state is TerminalSecondFactorState {
  return state === "expired" || state === "too-many" || state === "locked";
}

export interface SignUpErrorResult {
  /** The field to attach the message to, or null for the form as a whole. */
  field: "name" | "email" | "password" | null;
  message: string;
}

export function mapSignUpError(error: AuthClientError): SignUpErrorResult {
  switch (error.code) {
    case "INVALID_NAME":
      return { field: "name", message: AUTH_ERROR_CODES.INVALID_NAME.message };
    case "EMAIL_DOMAIN_NOT_ALLOWED":
      return {
        field: "email",
        message: AUTH_ERROR_CODES.EMAIL_DOMAIN_NOT_ALLOWED.message,
      };
    case "PASSWORD_TOO_SHORT":
      return { field: "password", message: AUTH_COPY.passwordTooShort };
    case "PASSWORD_TOO_LONG":
      return { field: "password", message: AUTH_COPY.passwordTooLong };
  }
  if (error.status === 403 && error.message) {
    // The preview environment's invite-only message.
    return { field: null, message: error.message };
  }
  if (error.status === 429) {
    return { field: null, message: AUTH_COPY.signUpRateLimited };
  }
  return { field: null, message: AUTH_COPY.unexpected };
}

export type EmailCodeErrorState =
  | "invalid"
  | "rate-limited"
  | "unavailable"
  | "blocked"
  | "unexpected";

/**
 * Better Auth's error for the code request or the code sign-in. A wrong,
 * expired, spent or ineligible code all read as `invalid`, so nothing tells an
 * existing account from an unknown one.
 */
export function mapEmailCodeError(error: AuthClientError): EmailCodeErrorState {
  if (error.code === AUTH_ERROR_CODES.ACCOUNT_BLOCKED.code) return "blocked";
  if (error.status === 429) return "rate-limited";
  if (error.status === 503 || error.code === "EMAIL_OTP_UNAVAILABLE") {
    return "unavailable";
  }
  // The server already answers a spent, expired or ineligible code as
  // INVALID_OTP; TOO_MANY_ATTEMPTS and OTP_EXPIRED are mapped here too only so
  // an answer that slipped past it still reads the same.
  if (
    error.code === "INVALID_OTP" ||
    error.code === "OTP_EXPIRED" ||
    error.code === "TOO_MANY_ATTEMPTS" ||
    error.code === "INVALID_REQUEST"
  ) {
    return "invalid";
  }
  return "unexpected";
}

export function emailCodeMessage(
  state: EmailCodeErrorState,
  retryAfterMinutes = 1,
): string {
  switch (state) {
    case "invalid":
      return AUTH_COPY.codeInvalid;
    case "rate-limited":
      return `Too many requests. Try again in ${retryAfterMinutes} ${retryAfterMinutes === 1 ? "minute" : "minutes"}.`;
    case "unavailable":
      return AUTH_COPY.codeUnavailable;
    case "blocked":
      return AUTH_COPY.signInBlocked;
    case "unexpected":
      return "Something went wrong. Try again.";
  }
}

export type RequestErrorState = "rate-limited" | "unexpected";

/** For forgot-password and the verification resend. */
export function mapRequestError(error: AuthClientError): RequestErrorState {
  return error.status === 429 ? "rate-limited" : "unexpected";
}

"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { AccountBlocked } from "@/components/auth/account-blocked";
import { AuthShell } from "@/components/auth/auth-shell";
import { PasskeySignIn } from "@/components/auth/passkey-sign-in";
import { PasswordField } from "@/components/auth/password-field";
import { ResendVerification } from "@/components/auth/resend-verification";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import type { BlockNotice } from "@/lib/account-blocks/schemas";
import { authClient, postEmailStep } from "@/lib/auth/client";
import {
  AUTH_COPY,
  BLOCKED_FALLBACK_NOTICE,
  blockedNotice,
  emailStepSchema,
  mapSignInError,
  signInMessage,
  signInSchema,
  type EmailStepValues,
  type SignInState,
  type SignInValues,
} from "@/lib/auth/forms";
import { completeSignIn } from "./actions";

const linkClass = "underline underline-offset-4 hover:text-foreground";

// Two steps of client state; the URL and its `redirect` param never change.
// Step 2 is the same for every address, so nothing here reveals whether an
// account exists or has a password.
export function LoginForm({
  emailCodeEnabled = false,
}: {
  /** Shows the link to /login/code; off while SGAUTH_EMAIL_OTP_ENABLED is off. */
  emailCodeEnabled?: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "password">("email");
  const [email, setEmail] = useState("");
  const [hint, setHint] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [signInState, setSignInState] = useState<SignInState | null>(null);
  const [navigating, setNavigating] = useState(false);
  const [blocked, setBlocked] = useState<BlockNotice | null>(null);

  const emailForm = useForm<EmailStepValues>({
    resolver: zodResolver(emailStepSchema),
    defaultValues: { email: "" },
  });
  const passwordForm = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { password: "" },
  });
  const { setFocus: focusEmail } = emailForm;
  const { setFocus: focusPassword } = passwordForm;

  useEffect(() => {
    if (step === "email") focusEmail("email");
    else focusPassword("password");
  }, [step, focusEmail, focusPassword]);

  async function submitEmail(values: EmailStepValues) {
    setEmailError(null);
    const outcome = await postEmailStep(values.email);
    if (outcome.kind === "field-error") {
      emailForm.setError("email", { message: outcome.message });
      return;
    }
    if (outcome.kind === "rate-limited") {
      setEmailError(AUTH_COPY.emailStepRateLimited);
      return;
    }
    setEmail(values.email);
    setHint(outcome.hint);
    setSignInState(null);
    passwordForm.reset();
    setStep("password");
  }

  async function submitPassword(values: SignInValues) {
    setSignInState(null);
    let failure: SignInState | null = null;
    let notice: BlockNotice | null = null;
    let secondFactor = false;
    try {
      const { data, error } = await authClient.signIn.email({
        email,
        password: values.password,
      });
      if (error) {
        failure = mapSignInError(error);
        if (failure === "blocked") {
          notice = blockedNotice(error) ?? BLOCKED_FALLBACK_NOTICE;
        }
      } else
        secondFactor =
          !!data && "twoFactorRedirect" in data && !!data.twoFactorRedirect;
    } catch {
      failure = "unexpected";
    }

    if (notice) {
      passwordForm.resetField("password");
      setBlocked(notice);
      return;
    }
    if (failure) {
      setSignInState(failure);
      passwordForm.resetField("password");
      focusPassword("password");
      return;
    }
    if (secondFactor) {
      // Stays pending until the browser leaves this page.
      setNavigating(true);
      router.push("/login/two-factor");
      return;
    }
    // Redirects; the form stays pending until the browser leaves.
    await completeSignIn();
  }

  function changeEmail() {
    setSignInState(null);
    setEmailError(null);
    setBlocked(null);
    emailForm.reset({ email });
    setStep("email");
  }

  if (blocked) {
    return <AccountBlocked notice={blocked} back={{ onClick: changeEmail }} />;
  }

  const newHere = (
    <>
      New here?{" "}
      <Link href="/sign-up" className={linkClass}>
        Create an account
      </Link>
    </>
  );

  if (step === "email") {
    return (
      <AuthShell
        title="Sign in"
        description="Enter your email to continue."
        footer={newHere}
        requiresJs
      >
        <Form {...emailForm}>
          <form
            onSubmit={emailForm.handleSubmit(submitEmail)}
            noValidate
            className="flex flex-col gap-4"
          >
            <FormField
              control={emailForm.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      type="email"
                      autoComplete="username webauthn"
                      maxLength={320}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {emailError ? (
              <p role="alert" className="text-sm text-destructive">
                {emailError}
              </p>
            ) : null}
            <Button
              type="submit"
              className="w-full"
              disabled={emailForm.formState.isSubmitting}
            >
              {emailForm.formState.isSubmitting ? "Continuing…" : "Continue"}
            </Button>
          </form>
        </Form>
        <PasskeySignIn onSignedIn={completeSignIn} onBlocked={setBlocked} />
      </AuthShell>
    );
  }

  const pending = passwordForm.formState.isSubmitting || navigating;

  return (
    <AuthShell
      title="Sign in"
      description="Enter your password."
      footer={newHere}
      requiresJs
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 font-medium break-all">{email}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Change email"
          onClick={changeEmail}
        >
          Change
        </Button>
      </div>
      <Form {...passwordForm}>
        <form
          onSubmit={passwordForm.handleSubmit(submitPassword)}
          noValidate
          className="flex flex-col gap-4"
        >
          {/* Pairs the saved credential with the address typed in step 1. */}
          <input
            type="email"
            name="email"
            autoComplete="username"
            value={email}
            readOnly
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
          />
          <FormField
            control={passwordForm.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-center justify-between gap-2">
                  <FormLabel>Password</FormLabel>
                  <Link
                    href="/forgot-password"
                    className={`${linkClass} text-sm text-muted-foreground`}
                  >
                    Forgot password?
                  </Link>
                </div>
                <FormControl>
                  <PasswordField {...field} autoComplete="current-password" />
                </FormControl>
                {hint ? (
                  <FormDescription>{AUTH_COPY.firstSignInHint}</FormDescription>
                ) : null}
                <FormMessage />
                {emailCodeEnabled ? (
                  <p className="text-sm text-muted-foreground">
                    Forgot your password?{" "}
                    <Link href="/login/code" className={linkClass}>
                      Email me a sign-in code instead
                    </Link>
                    .
                  </p>
                ) : null}
              </FormItem>
            )}
          />
          {signInState ? (
            <p role="alert" className="text-sm text-destructive">
              {signInMessage(signInState)}
            </p>
          ) : null}
          {signInState === "unverified" ? (
            <ResendVerification email={email} />
          ) : null}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </Form>
    </AuthShell>
  );
}

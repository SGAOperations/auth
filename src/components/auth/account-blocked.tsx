"use client";

import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button, buttonVariants } from "@/components/ui/button";
import type { BlockNotice } from "@/lib/account-blocks/schemas";
import { AUTH_COPY } from "@/lib/auth/forms";
import { cn } from "@/lib/utils";

/**
 * The sign-in screen for an account an admin has blocked (#406). The admin's
 * text is rendered as plain text that keeps its line breaks, never as HTML or
 * markdown. The only way out is back to sign in: there is deliberately no link
 * to SGAuth's home page.
 */
export function AccountBlocked({
  notice,
  back,
}: {
  notice: BlockNotice;
  back: { href: string } | { onClick: () => void };
}) {
  return (
    <AuthShell
      title={AUTH_COPY.blockedTitle}
      description={AUTH_COPY.blockedDescription}
      requiresJs
    >
      <section className="flex flex-col gap-1">
        <h2 className="text-sm font-medium">{AUTH_COPY.blockedReason}</h2>
        <p className="text-sm whitespace-pre-line">{notice.reason}</p>
      </section>
      <section className="flex flex-col gap-1">
        <h2 className="text-sm font-medium">{AUTH_COPY.blockedNextSteps}</h2>
        <p className="text-sm whitespace-pre-line">{notice.nextSteps}</p>
      </section>
      {"href" in back ? (
        <Link
          href={back.href}
          className={cn(buttonVariants({ variant: "outline" }), "w-full")}
        >
          {AUTH_COPY.blockedBack}
        </Link>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={back.onClick}
        >
          {AUTH_COPY.blockedBack}
        </Button>
      )}
    </AuthShell>
  );
}

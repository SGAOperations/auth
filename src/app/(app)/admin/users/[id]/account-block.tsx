"use client";

import { useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { DisabledReason } from "@/components/admin/disabled-reason";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAdminAction } from "@/hooks/use-admin-action";
import { BLOCK_TEXT_MAX, blockBody } from "@/lib/account-blocks/schemas";
import { formatDate } from "@/lib/admin/format";
import { cn } from "@/lib/utils";
import { blockUser, liftBlock } from "../actions";

const selectClass = cn(
  "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none transition-colors",
  "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30",
);

export interface BlockTypeOption {
  id: string;
  name: string;
  defaultReason: string;
  defaultNextSteps: string;
}

export interface ActiveBlockView {
  reason: string;
  nextSteps: string;
  /** ISO time. */
  createdAt: string;
  blockTypeName: string | null;
  blockedBy: string;
}

function BlockText({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-sm font-medium">{label}</dt>
      <dd className="text-sm whitespace-pre-line text-muted-foreground">
        {text}
      </dd>
    </div>
  );
}

export function AccountBlock({
  userId,
  name,
  block,
  blockTypes,
  blockReason,
  liftReason,
}: {
  userId: string;
  /** What the dialogs call the user. */
  name: string;
  block: ActiveBlockView | null;
  /** The enabled block types the dialog offers. */
  blockTypes: readonly BlockTypeOption[];
  /** The text that explains a disabled "Block account", or null when enabled. */
  blockReason: string | null;
  /** The text that explains a disabled "Lift block", or null when enabled. */
  liftReason: string | null;
}) {
  const { run, pending } = useAdminAction();
  const [blockOpen, setBlockOpen] = useState(false);
  const [liftOpen, setLiftOpen] = useState(false);
  const [typeId, setTypeId] = useState("");
  const [reason, setReason] = useState("");
  const [nextSteps, setNextSteps] = useState("");

  const parsed = blockBody.safeParse({
    blockTypeId: typeId === "" ? null : typeId,
    reason,
    nextSteps,
  });

  function openBlock() {
    setTypeId("");
    setReason("");
    setNextSteps("");
    setBlockOpen(true);
  }

  function chooseType(id: string) {
    setTypeId(id);
    const type = blockTypes.find((option) => option.id === id);
    if (!type) return;
    setReason(type.defaultReason);
    setNextSteps(type.defaultNextSteps);
  }

  function submitBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parsed.success || pending) return;
    // Close first, so the re-auth prompt never stacks on this dialog.
    setBlockOpen(false);
    void run(() => blockUser(userId, parsed.data), {
      success: `${name} is blocked and signed out.`,
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Account block</CardTitle>
        <CardDescription>
          {block
            ? "This person can't sign in or use SGA tools until an admin lifts the block."
            : "Stop this person signing in or using SGA tools, and tell them why."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {block ? (
          <>
            <dl className="flex flex-col gap-3">
              <BlockText label="Reason" text={block.reason} />
              <BlockText label="What to do next" text={block.nextSteps} />
              <BlockText label="Type" text={block.blockTypeName ?? "None"} />
            </dl>
            <p className="text-sm text-muted-foreground">
              Blocked by {block.blockedBy} on {formatDate(block.createdAt)}
            </p>
            <DisabledReason reason={liftReason} busy={pending}>
              {(controlProps) => (
                <Button
                  type="button"
                  variant="outline"
                  className="w-fit"
                  {...controlProps}
                  onClick={() => setLiftOpen(true)}
                >
                  Lift block
                </Button>
              )}
            </DisabledReason>
          </>
        ) : (
          <DisabledReason reason={blockReason} busy={pending}>
            {(controlProps) => (
              <Button
                type="button"
                variant="destructive"
                className="w-fit"
                {...controlProps}
                onClick={openBlock}
              >
                Block account…
              </Button>
            )}
          </DisabledReason>
        )}
      </CardContent>

      <AlertDialog open={blockOpen} onOpenChange={setBlockOpen}>
        <AlertDialogContent>
          <form onSubmit={submitBlock} className="contents">
            <AlertDialogHeader>
              <AlertDialogTitle>Block {name}?</AlertDialogTitle>
              <AlertDialogDescription>
                They&apos;ll be signed out everywhere and can&apos;t sign in
                until an admin lifts the block.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="block-type">Start from a block type</Label>
                <select
                  id="block-type"
                  className={selectClass}
                  value={typeId}
                  onChange={(event) => chooseType(event.target.value)}
                >
                  <option value="">None (write your own)</option>
                  {blockTypes.map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">
                  Choosing a type fills in its text. You can edit it before
                  blocking.
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="block-reason">Reason</Label>
                <Textarea
                  id="block-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={BLOCK_TEXT_MAX}
                  required
                />
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {reason.length} / {BLOCK_TEXT_MAX}
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="block-next-steps">What to do next</Label>
                <Textarea
                  id="block-next-steps"
                  value={nextSteps}
                  onChange={(event) => setNextSteps(event.target.value)}
                  maxLength={BLOCK_TEXT_MAX}
                  required
                />
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {nextSteps.length} / {BLOCK_TEXT_MAX}
                </p>
              </div>
              <p className="text-sm text-muted-foreground">
                The user sees both on the sign-in screen. Don&apos;t include
                anything they shouldn&apos;t read.
              </p>
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <Button
                type="submit"
                variant="destructive"
                disabled={!parsed.success || pending}
              >
                {pending ? "Blocking…" : "Block account"}
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>

      <ConfirmDialog
        open={liftOpen}
        onOpenChange={setLiftOpen}
        title={`Lift the block on ${name}?`}
        description="They can sign in and use SGA tools again. Their old sessions stay ended."
        confirmLabel="Lift block"
        onConfirm={() =>
          void run(() => liftBlock(userId), {
            success: `${name} can sign in again.`,
          })
        }
      />
    </Card>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  BLOCK_TYPE_FAILURE_COPY,
  BLOCK_TYPE_UNEXPECTED_COPY,
  type BlockTypeActionResult,
} from "@/lib/account-blocks/form";
import type { BlockTypeRow } from "@/lib/account-blocks/queries";
import {
  BLOCK_TEXT_MAX,
  BLOCK_TYPE_NAME_MAX,
  blockTypeInput,
} from "@/lib/account-blocks/schemas";
import {
  createBlockType,
  setBlockTypeDisabled,
  updateBlockType,
} from "./actions";

/** `null` while closed, `"new"` for the create dialog, else the type being edited. */
type Editing = BlockTypeRow | "new" | null;

export function BlockTypesManager({
  types,
}: {
  types: readonly BlockTypeRow[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);
  const [name, setName] = useState("");
  const [defaultReason, setDefaultReason] = useState("");
  const [defaultNextSteps, setDefaultNextSteps] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [disabling, setDisabling] = useState<BlockTypeRow | null>(null);
  const [pending, setPending] = useState(false);

  const parsed = blockTypeInput.safeParse({
    name,
    defaultReason,
    defaultNextSteps,
  });

  function openEditor(next: Exclude<Editing, null>) {
    setName(next === "new" ? "" : next.name);
    setDefaultReason(next === "new" ? "" : next.defaultReason);
    setDefaultNextSteps(next === "new" ? "" : next.defaultNextSteps);
    setFieldError(null);
    setEditing(next);
  }

  /** Runs one action, toasting every outcome. Returns whether it succeeded. */
  async function attempt(
    call: () => Promise<BlockTypeActionResult>,
    success: (result: Extract<BlockTypeActionResult, { ok: true }>) => string,
  ): Promise<{ ok: boolean; code?: string }> {
    setPending(true);
    try {
      const result = await call();
      if (result.ok) {
        toast.success(success(result));
        router.refresh();
        return { ok: true };
      }
      if (result.code === "NOT_FOUND") router.refresh();
      return { ok: false, code: result.code };
    } catch {
      toast.error(BLOCK_TYPE_UNEXPECTED_COPY);
      return { ok: false };
    } finally {
      setPending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parsed.success || pending || editing === null) return;
    const target = editing;
    const outcome = await attempt(
      () =>
        target === "new"
          ? createBlockType(parsed.data)
          : updateBlockType(target.id, parsed.data),
      (result) =>
        result.unchanged
          ? "No changes to save."
          : target === "new"
            ? "Block type created."
            : "Block type updated.",
    );
    if (outcome.ok) {
      setEditing(null);
      return;
    }
    if (outcome.code === "NAME_TAKEN") {
      setFieldError(BLOCK_TYPE_FAILURE_COPY.NAME_TAKEN);
    } else if (outcome.code === "NOT_FOUND") {
      setEditing(null);
      toast.error(BLOCK_TYPE_FAILURE_COPY.NOT_FOUND);
    } else if (outcome.code !== undefined) {
      toast.error(
        BLOCK_TYPE_FAILURE_COPY[
          outcome.code as keyof typeof BLOCK_TYPE_FAILURE_COPY
        ],
      );
    }
  }

  async function toggle(type: BlockTypeRow, disabled: boolean) {
    const outcome = await attempt(
      () => setBlockTypeDisabled(type.id, disabled),
      () =>
        disabled ? `${type.name} disabled.` : `${type.name} enabled again.`,
    );
    if (!outcome.ok && outcome.code !== undefined) {
      toast.error(
        BLOCK_TYPE_FAILURE_COPY[
          outcome.code as keyof typeof BLOCK_TYPE_FAILURE_COPY
        ],
      );
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Block types</h1>
          <p className="text-muted-foreground">
            Reusable reasons and next steps for account blocks.
          </p>
        </div>
        <Button type="button" onClick={() => openEditor("new")}>
          New block type
        </Button>
      </div>

      {types.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No block types yet</EmptyTitle>
            <EmptyDescription>
              You can still block an account and write the reason yourself.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button type="button" onClick={() => openEditor("new")}>
              New block type
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Default reason</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {types.map((type) => (
              <TableRow key={type.id}>
                <TableCell className="font-medium">{type.name}</TableCell>
                <TableCell className="max-w-xs truncate text-muted-foreground">
                  {type.defaultReason}
                </TableCell>
                <TableCell>
                  {type.disabled ? (
                    <Badge variant="secondary">Disabled</Badge>
                  ) : (
                    <Badge variant="outline">Active</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() => openEditor(type)}
                    >
                      Edit
                    </Button>
                    {type.disabled ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        onClick={() => void toggle(type, false)}
                      >
                        Enable
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        onClick={() => setDisabling(type)}
                      >
                        Disable
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <form onSubmit={submit} className="contents">
            <DialogHeader>
              <DialogTitle>
                {editing === "new" ? "New block type" : "Edit block type"}
              </DialogTitle>
              <DialogDescription>
                The text fills the block dialog when an admin picks this type.
                Blocks that already exist keep their own text.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="block-type-name">Name</Label>
                <Input
                  id="block-type-name"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setFieldError(null);
                  }}
                  maxLength={BLOCK_TYPE_NAME_MAX}
                  autoComplete="off"
                  aria-invalid={fieldError !== null}
                  aria-describedby={
                    fieldError ? "block-type-name-error" : undefined
                  }
                  required
                />
                {fieldError ? (
                  <p
                    id="block-type-name-error"
                    role="alert"
                    className="text-sm text-destructive"
                  >
                    {fieldError}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="block-type-reason">Default reason</Label>
                <Textarea
                  id="block-type-reason"
                  value={defaultReason}
                  onChange={(event) => setDefaultReason(event.target.value)}
                  maxLength={BLOCK_TEXT_MAX}
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="block-type-next-steps">
                  Default next steps
                </Label>
                <Textarea
                  id="block-type-next-steps"
                  value={defaultNextSteps}
                  onChange={(event) => setDefaultNextSteps(event.target.value)}
                  maxLength={BLOCK_TEXT_MAX}
                  required
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditing(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!parsed.success || pending}>
                {pending ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={disabling !== null}
        onOpenChange={(open) => {
          if (!open) setDisabling(null);
        }}
        title={`Disable ${disabling?.name ?? ""}?`}
        description="It won't be offered for new blocks. Existing blocks keep their text."
        confirmLabel="Disable"
        onConfirm={() => {
          if (disabling) void toggle(disabling, true);
        }}
      />
    </>
  );
}

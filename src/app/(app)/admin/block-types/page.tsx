import type { Metadata } from "next";
import { listBlockTypes } from "@/lib/account-blocks/queries";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { BlockTypesManager } from "./block-types-manager";

export const metadata: Metadata = { title: "Block Types" };

const PATH = "/admin/block-types";

export default async function BlockTypesPage() {
  // The layout is skipped on soft navigation, so the page checks again.
  await requireAdmin(PATH);

  const types = await listBlockTypes(prisma, { includeDisabled: true });

  return (
    <div className="flex flex-col gap-6">
      <BlockTypesManager types={types} />
    </div>
  );
}

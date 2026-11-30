import type { NextRequest } from "next/server";
import { liveAdminUserHandlers } from "@/lib/admin/users/server";
import { logger } from "@/lib/log";
import { withRequestLogging } from "@/lib/log/request";

export const runtime = "nodejs";

const ROUTE = "/api/sgauth/admin/users/[id]/block";

type Ctx = { params: Promise<{ id: string }> };

// The logic lives in src/lib/admin/users; this file only binds it. POST blocks
// the account (BLOCK_CREATED) and DELETE lifts the block (BLOCK_LIFTED).
export const POST = (request: NextRequest, ctx: Ctx) =>
  withRequestLogging(
    ROUTE,
    (req) => liveAdminUserHandlers.block(req, ctx),
    logger,
  )(request);

export const DELETE = (request: NextRequest, ctx: Ctx) =>
  withRequestLogging(
    ROUTE,
    (req) => liveAdminUserHandlers.liftBlock(req, ctx),
    logger,
  )(request);

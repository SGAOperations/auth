-- #406: admin account blocks and block types.
--
-- Tables, indexes and foreign keys written by hand to match Prisma's output for
-- prisma/schema.prisma, and verified by the CI migrations drift check. The
-- partial unique index, the CHECKs and the trigger at the end are hand-written:
-- Prisma cannot express them. Expand-only: two new tables, nothing existing
-- changes, so the code deployed while this runs keeps working
-- (docs/MIGRATIONS.md).
--
-- Reversal: run
--   npx prisma db execute --file prisma/migrations/20261130000000_account_blocks/down.sql

-- CreateTable
CREATE TABLE "BlockType" (
    "id" TEXT NOT NULL,
    "name" CITEXT NOT NULL,
    "defaultReason" TEXT NOT NULL,
    "defaultNextSteps" TEXT NOT NULL,
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BlockType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountBlock" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "blockTypeId" TEXT,
    "reason" TEXT NOT NULL,
    "nextSteps" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "liftedAt" TIMESTAMP(3),
    "liftedById" TEXT,

    CONSTRAINT "AccountBlock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BlockType_name_key" ON "BlockType"("name");

-- CreateIndex
CREATE INDEX "AccountBlock_userId_idx" ON "AccountBlock"("userId");

-- AddForeignKey
ALTER TABLE "AccountBlock" ADD CONSTRAINT "AccountBlock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountBlock" ADD CONSTRAINT "AccountBlock_blockTypeId_fkey" FOREIGN KEY ("blockTypeId") REFERENCES "BlockType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountBlock" ADD CONSTRAINT "AccountBlock_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountBlock" ADD CONSTRAINT "AccountBlock_liftedById_fkey" FOREIGN KEY ("liftedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- At most one active block per user.
CREATE UNIQUE INDEX "AccountBlock_userId_active_key" ON "AccountBlock"("userId") WHERE "liftedAt" IS NULL;

-- Backstops for the zod schemas in src/lib/account-blocks/schemas.ts. The
-- numbers below mirror BLOCK_TEXT_MAX and BLOCK_TYPE_NAME_MAX.
ALTER TABLE "BlockType" ADD CONSTRAINT "BlockType_name_length_check" CHECK (char_length(btrim("name")) BETWEEN 1 AND 80);

ALTER TABLE "BlockType" ADD CONSTRAINT "BlockType_defaultReason_length_check" CHECK (char_length(btrim("defaultReason")) BETWEEN 1 AND 1000);

ALTER TABLE "BlockType" ADD CONSTRAINT "BlockType_defaultNextSteps_length_check" CHECK (char_length(btrim("defaultNextSteps")) BETWEEN 1 AND 1000);

ALTER TABLE "AccountBlock" ADD CONSTRAINT "AccountBlock_reason_length_check" CHECK (char_length(btrim("reason")) BETWEEN 1 AND 1000);

ALTER TABLE "AccountBlock" ADD CONSTRAINT "AccountBlock_nextSteps_length_check" CHECK (char_length(btrim("nextSteps")) BETWEEN 1 AND 1000);

-- Nobody blocks themselves.
ALTER TABLE "AccountBlock" ADD CONSTRAINT "AccountBlock_not_self_check" CHECK ("userId" <> "createdById");

-- A lift records who lifted it, and only a lift does.
ALTER TABLE "AccountBlock" ADD CONSTRAINT "AccountBlock_lift_pair_check" CHECK (("liftedAt" IS NULL) = ("liftedById" IS NULL));

-- Nobody blocks the Primary Admin (ENGINEERING §2: the Postgres backstop for
-- the authz rule). Fires on insert only, so a Primary Admin who was blocked
-- before a transfer completed can still be lifted.
CREATE FUNCTION account_block_target_not_primary_admin() RETURNS trigger AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "User" WHERE "id" = NEW."userId" AND "isPrimaryAdmin"
    ) THEN
        RAISE EXCEPTION 'account_block_target_not_primary_admin: the Primary Admin cannot be blocked'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AccountBlock_target_not_primary_admin"
BEFORE INSERT ON "AccountBlock"
FOR EACH ROW EXECUTE FUNCTION account_block_target_not_primary_admin();

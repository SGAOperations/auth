-- Reverses migration.sql in this directory. No BEGIN/COMMIT: the caller controls
-- the transaction. Drops every account block and block type.

DROP TABLE IF EXISTS "AccountBlock";
DROP TABLE IF EXISTS "BlockType";
DROP FUNCTION IF EXISTS account_block_target_not_primary_admin();

-- Lets a later `migrate deploy` apply the migration again cleanly.
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261130000000_account_blocks';

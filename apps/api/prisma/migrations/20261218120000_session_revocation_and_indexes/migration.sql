-- Session revocation and optional passwords.
-- Both are metadata-only changes on PostgreSQL 11+ (no table rewrite):
--   * tokenVersion: existing users start at 0, which matches refresh tokens
--     issued before this deploy (they carry no version and are read as 0),
--     so nobody is logged out by the deploy itself.
--   * password: nullable so Google sign-in accounts can exist without one.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "tokenVersion" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "password" DROP NOT NULL;

-- New indexes are created before the ones they replace are dropped, so the
-- tables are never left without an index on these columns.

-- CreateIndex
CREATE INDEX "tasks_projectId_deletedAt_status_position_idx" ON "tasks"("projectId", "deletedAt", "status", "position");

-- CreateIndex
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "notifications_userId_read_idx" ON "notifications"("userId", "read");

-- DropIndex: covered by the new composite index (projectId is its first column)
DROP INDEX "tasks_projectId_idx";

-- DropIndex: duplicate of the unique index "invites_token_key"
DROP INDEX "invites_token_idx";

-- DropIndex: covered by notifications_userId_createdAt_idx / notifications_userId_read_idx
DROP INDEX "notifications_userId_idx";

-- DropIndex: a boolean on its own is too unselective to help any query
DROP INDEX "notifications_read_idx";

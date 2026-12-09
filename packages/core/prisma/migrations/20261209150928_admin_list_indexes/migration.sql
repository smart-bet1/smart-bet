-- Plain CREATE INDEX, not CONCURRENTLY: Prisma runs a migration file as one transaction, where
-- CONCURRENTLY is not allowed, and these tables are still small enough to lock briefly.

-- CreateIndex
CREATE INDEX "feedback_created_at_id_idx" ON "feedback"("created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "invite_created_at_id_idx" ON "invite"("created_at" DESC, "id" DESC) WHERE (used_at IS NULL);

-- CreateIndex
CREATE INDEX "rate_limit_last_request_idx" ON "rate_limit"("last_request");

-- CreateIndex
CREATE INDEX "user_created_at_id_idx" ON "user"("created_at" DESC, "id" DESC);

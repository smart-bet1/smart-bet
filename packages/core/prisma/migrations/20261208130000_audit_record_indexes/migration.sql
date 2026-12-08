-- Plain CREATE INDEX, not CONCURRENTLY: Prisma runs a migration file as one transaction, where
-- CONCURRENTLY is not allowed, and audit_record is still small enough to lock briefly.

-- CreateIndex
CREATE INDEX "audit_record_at_id_idx" ON "audit_record"("at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "audit_record_actor_id_idx" ON "audit_record"("actor_id");

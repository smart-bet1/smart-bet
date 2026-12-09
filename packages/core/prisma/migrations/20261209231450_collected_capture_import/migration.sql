-- CreateTable
CREATE TABLE "collected_capture_import" (
    "capture_id" BIGINT NOT NULL,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "retryable" BOOLEAN NOT NULL DEFAULT false,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collected_capture_import_pkey" PRIMARY KEY ("capture_id")
);

-- Prisma does not model CHECK constraints; they keep the log's states consistent.
ALTER TABLE "collected_capture_import"
  ADD CONSTRAINT "collected_capture_import_outcome_check"
  CHECK ("outcome" IN ('imported', 'rejected')),
  ADD CONSTRAINT "collected_capture_import_reason_check"
  CHECK (("outcome" = 'rejected') = ("reason" IS NOT NULL)),
  ADD CONSTRAINT "collected_capture_import_retryable_check"
  CHECK (NOT "retryable" OR "outcome" = 'rejected');

-- CreateTable
CREATE TABLE "baza_filter_usage" (
    "account_id" TEXT NOT NULL,
    "last_applied_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "baza_filter_usage_pkey" PRIMARY KEY ("account_id")
);

-- CreateIndex
CREATE INDEX "baza_filter_usage_last_applied_at_idx" ON "baza_filter_usage"("last_applied_at");

-- AddForeignKey
ALTER TABLE "baza_filter_usage" ADD CONSTRAINT "baza_filter_usage_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

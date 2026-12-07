-- CreateEnum
CREATE TYPE "feedback_category" AS ENUM ('bug', 'idea', 'data');

-- CreateEnum
CREATE TYPE "feedback_status" AS ENUM ('new', 'in_progress', 'done');

-- CreateTable
CREATE TABLE "feedback" (
    "id" UUID NOT NULL,
    "author_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "category" "feedback_category",
    "status" "feedback_status" NOT NULL DEFAULT 'new',
    "url" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    "theme" TEXT NOT NULL,
    "app_version" TEXT NOT NULL,
    "context_truncated" BOOLEAN NOT NULL DEFAULT false,
    "client_time" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "feedback_status_created_at_idx" ON "feedback"("status", "created_at");

-- CreateIndex
CREATE INDEX "feedback_author_id_idx" ON "feedback"("author_id");

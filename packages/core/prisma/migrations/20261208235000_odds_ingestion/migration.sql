-- CreateEnum
CREATE TYPE "odds_capture_kind" AS ENUM ('archive', 'refresh');

-- CreateTable
CREATE TABLE "ingested_fixture" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,

    CONSTRAINT "ingested_fixture_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingested_fixture_capture" (
    "id" BIGSERIAL NOT NULL,
    "fixture_id" UUID NOT NULL,
    "source_url" TEXT NOT NULL,
    "competition" TEXT NOT NULL,
    "fixture_date" DATE NOT NULL,
    "kickoff_at" TIMESTAMPTZ(3),
    "home_team" TEXT NOT NULL,
    "away_team" TEXT NOT NULL,
    "home_goals" INTEGER,
    "away_goals" INTEGER,
    "capture_kind" "odds_capture_kind" NOT NULL,
    "capture_key" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingested_fixture_capture_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingested_odds" (
    "id" BIGSERIAL NOT NULL,
    "capture_id" BIGINT NOT NULL,
    "market" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "selection" TEXT NOT NULL,
    "price" DECIMAL(9,4) NOT NULL,

    CONSTRAINT "ingested_odds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingested_archive_day" (
    "provider" TEXT NOT NULL,
    "fixture_date" DATE NOT NULL,
    "fixtures" INTEGER NOT NULL,
    "completed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingested_archive_day_pkey" PRIMARY KEY ("provider","fixture_date")
);

-- CreateIndex
CREATE UNIQUE INDEX "ingested_fixture_provider_external_id_key" ON "ingested_fixture"("provider", "external_id");

-- CreateIndex
CREATE INDEX "ingested_fixture_capture_fixture_id_received_at_idx" ON "ingested_fixture_capture"("fixture_id", "received_at");

-- CreateIndex
CREATE INDEX "ingested_fixture_capture_competition_fixture_date_idx" ON "ingested_fixture_capture"("competition", "fixture_date");

-- CreateIndex
CREATE UNIQUE INDEX "ingested_fixture_capture_fixture_id_capture_key_key" ON "ingested_fixture_capture"("fixture_id", "capture_key");

-- CreateIndex
CREATE UNIQUE INDEX "ingested_odds_capture_id_market_line_selection_key" ON "ingested_odds"("capture_id", "market", "line", "selection");

-- AddForeignKey
ALTER TABLE "ingested_fixture_capture" ADD CONSTRAINT "ingested_fixture_capture_fixture_id_fkey" FOREIGN KEY ("fixture_id") REFERENCES "ingested_fixture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ingested_odds" ADD CONSTRAINT "ingested_odds_capture_id_fkey" FOREIGN KEY ("capture_id") REFERENCES "ingested_fixture_capture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

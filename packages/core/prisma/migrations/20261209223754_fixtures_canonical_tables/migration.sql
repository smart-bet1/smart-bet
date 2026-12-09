-- CreateTable
CREATE TABLE "championship" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "championship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "championship_alias" (
    "source" TEXT NOT NULL,
    "source_name" TEXT NOT NULL,
    "championship_id" UUID NOT NULL,

    CONSTRAINT "championship_alias_pkey" PRIMARY KEY ("source","source_name")
);

-- CreateTable
CREATE TABLE "team" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_alias" (
    "source" TEXT NOT NULL,
    "source_name" TEXT NOT NULL,
    "team_id" UUID NOT NULL,

    CONSTRAINT "team_alias_pkey" PRIMARY KEY ("source","source_name")
);

-- CreateTable
CREATE TABLE "fixture" (
    "id" UUID NOT NULL,
    "championship_id" UUID NOT NULL,
    "home_team_id" UUID NOT NULL,
    "away_team_id" UUID NOT NULL,
    "kickoff_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fixture_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fixture_ref" (
    "source" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "fixture_id" UUID NOT NULL,

    CONSTRAINT "fixture_ref_pkey" PRIMARY KEY ("source","external_id")
);

-- CreateTable
CREATE TABLE "fixture_result" (
    "id" BIGSERIAL NOT NULL,
    "fixture_id" UUID NOT NULL,
    "home_goals" INTEGER NOT NULL,
    "away_goals" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "source_record" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "available_at" TIMESTAMPTZ(3) NOT NULL,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fixture_result_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "odds_price" (
    "id" BIGSERIAL NOT NULL,
    "fixture_id" UUID NOT NULL,
    "market" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "price" DECIMAL(9,4) NOT NULL,
    "source" TEXT NOT NULL,
    "bookmaker" TEXT,
    "source_record" TEXT NOT NULL,
    "source_url" TEXT,
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "available_at" TIMESTAMPTZ(3) NOT NULL,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "odds_price_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "championship_alias_championship_id_idx" ON "championship_alias"("championship_id");

-- CreateIndex
CREATE INDEX "team_alias_team_id_idx" ON "team_alias"("team_id");

-- CreateIndex
CREATE INDEX "fixture_championship_id_kickoff_at_idx" ON "fixture"("championship_id", "kickoff_at");

-- CreateIndex
CREATE INDEX "fixture_home_team_id_kickoff_at_idx" ON "fixture"("home_team_id", "kickoff_at");

-- CreateIndex
CREATE INDEX "fixture_away_team_id_kickoff_at_idx" ON "fixture"("away_team_id", "kickoff_at");

-- CreateIndex
CREATE INDEX "fixture_kickoff_at_idx" ON "fixture"("kickoff_at");

-- CreateIndex
CREATE INDEX "fixture_ref_fixture_id_idx" ON "fixture_ref"("fixture_id");

-- CreateIndex
CREATE UNIQUE INDEX "fixture_result_source_record_key" ON "fixture_result"("source_record");

-- CreateIndex
CREATE INDEX "fixture_result_fixture_id_available_at_idx" ON "fixture_result"("fixture_id", "available_at");

-- CreateIndex
CREATE INDEX "odds_price_fixture_id_market_line_outcome_available_at_idx" ON "odds_price"("fixture_id", "market", "line", "outcome", "available_at");

-- CreateIndex
CREATE UNIQUE INDEX "odds_price_source_record_market_line_outcome_key" ON "odds_price"("source_record", "market", "line", "outcome");

-- AddForeignKey
ALTER TABLE "championship_alias" ADD CONSTRAINT "championship_alias_championship_id_fkey" FOREIGN KEY ("championship_id") REFERENCES "championship"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_alias" ADD CONSTRAINT "team_alias_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixture" ADD CONSTRAINT "fixture_championship_id_fkey" FOREIGN KEY ("championship_id") REFERENCES "championship"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixture" ADD CONSTRAINT "fixture_home_team_id_fkey" FOREIGN KEY ("home_team_id") REFERENCES "team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixture" ADD CONSTRAINT "fixture_away_team_id_fkey" FOREIGN KEY ("away_team_id") REFERENCES "team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixture_ref" ADD CONSTRAINT "fixture_ref_fixture_id_fkey" FOREIGN KEY ("fixture_id") REFERENCES "fixture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixture_result" ADD CONSTRAINT "fixture_result_fixture_id_fkey" FOREIGN KEY ("fixture_id") REFERENCES "fixture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "odds_price" ADD CONSTRAINT "odds_price_fixture_id_fkey" FOREIGN KEY ("fixture_id") REFERENCES "fixture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

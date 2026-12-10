-- DropIndex
DROP INDEX "fixture_championship_id_kickoff_at_idx";

-- DropIndex
DROP INDEX "fixture_kickoff_at_idx";

-- CreateIndex
CREATE INDEX "fixture_championship_id_kickoff_at_id_idx" ON "fixture"("championship_id", "kickoff_at", "id");

-- CreateIndex
CREATE INDEX "fixture_kickoff_at_id_idx" ON "fixture"("kickoff_at", "id");

-- CreateIndex
CREATE INDEX "odds_price_market_line_outcome_price_idx" ON "odds_price"("market", "line", "outcome", "price");

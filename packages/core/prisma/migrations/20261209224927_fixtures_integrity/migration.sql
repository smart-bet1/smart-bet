-- AlterTable
ALTER TABLE "fixture" ALTER COLUMN "updated_at" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "fixture_result" ADD COLUMN     "source_url" TEXT;

-- CHECK constraints are not modelled in schema.prisma; Prisma Migrate leaves them in place.
-- The sources ranked by SOURCE_ORDER (src/modules/fixtures/domain/record-choice.ts).
ALTER TABLE "odds_price" ADD CONSTRAINT "odds_price_source_check"
  CHECK ("source" IN ('primatips', 'odds_history'));
ALTER TABLE "fixture_result" ADD CONSTRAINT "fixture_result_source_check"
  CHECK ("source" IN ('primatips', 'odds_history'));

-- The form canonicalLine writes: "" or a plain decimal without trailing zeros, never "-0".
ALTER TABLE "odds_price" ADD CONSTRAINT "odds_price_line_check"
  CHECK ("line" = '' OR ("line" ~ '^-?(0|[1-9][0-9]*)(\.[0-9]*[1-9])?$' AND "line" <> '-0'));

ALTER TABLE "odds_price" ADD CONSTRAINT "odds_price_price_check" CHECK ("price" > 1);
ALTER TABLE "fixture_result" ADD CONSTRAINT "fixture_result_goals_check"
  CHECK ("home_goals" >= 0 AND "away_goals" >= 0);

-- availableAt is the earlier of receivedAt and a kickoff-based bound, so never after receivedAt.
ALTER TABLE "odds_price" ADD CONSTRAINT "odds_price_available_at_check"
  CHECK ("available_at" <= "received_at");
ALTER TABLE "fixture_result" ADD CONSTRAINT "fixture_result_available_at_check"
  CHECK ("available_at" <= "received_at");

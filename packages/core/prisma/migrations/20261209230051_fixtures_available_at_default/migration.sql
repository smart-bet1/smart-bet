-- AlterTable
ALTER TABLE "fixture_result" ALTER COLUMN "available_at" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "odds_price" ALTER COLUMN "available_at" SET DEFAULT CURRENT_TIMESTAMP;

-- The triggers of 20261209225512_fixtures_available_at_triggers set available_at; the default only
-- lets writers leave it out. Without STRICT, a missing fixture yields a NULL kickoff here and the
-- foreign key then reports the bad fixture_id. These stay the SQL forms of priceAvailableAt and
-- resultAvailableAt (src/modules/fixtures/domain/availability.ts); change both together.
--
-- Lock order: each trigger takes FOR SHARE on its fixture row, and a kickoff change takes it FOR
-- UPDATE. Price and result rows are insert-only. A writer that touches several fixtures in one
-- transaction first locks them in id order (SELECT ... FROM fixture WHERE id IN (...) ORDER BY id
-- FOR UPDATE), or writes one fixture per transaction, so two writers cannot deadlock.
CREATE OR REPLACE FUNCTION odds_price_set_available_at() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  kickoff timestamptz;
BEGIN
  SELECT kickoff_at INTO kickoff FROM fixture WHERE id = NEW.fixture_id FOR SHARE;
  NEW.available_at := LEAST(NEW.received_at, kickoff);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION fixture_result_set_available_at() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  kickoff timestamptz;
BEGIN
  SELECT kickoff_at INTO kickoff FROM fixture WHERE id = NEW.fixture_id FOR SHARE;
  -- A result is the final score: one received at or before kickoff is refused.
  IF NEW.received_at <= kickoff THEN
    RAISE EXCEPTION 'fixture_result received at % is not after kickoff % of fixture %',
      NEW.received_at, kickoff, NEW.fixture_id
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.available_at := LEAST(NEW.received_at, kickoff + interval '3 hours');
  RETURN NEW;
END;
$$;

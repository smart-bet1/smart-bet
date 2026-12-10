-- available_at is set here, from the fixture's current kickoff, so no writer can store another
-- value and a kickoff change cannot race an import. These are the SQL forms of priceAvailableAt
-- and resultAvailableAt (src/modules/fixtures/domain/availability.ts); change both together.
-- Prisma Migrate does not model functions or triggers and leaves them in place.

-- FOR SHARE waits for a concurrent kickoff change to commit and then reads its kickoff; a kickoff
-- change waits for this row's transaction, and its recompute below then sees the row.
CREATE FUNCTION odds_price_set_available_at() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  kickoff timestamptz;
BEGIN
  SELECT kickoff_at INTO STRICT kickoff FROM fixture WHERE id = NEW.fixture_id FOR SHARE;
  NEW.available_at := LEAST(NEW.received_at, kickoff);
  RETURN NEW;
END;
$$;

CREATE FUNCTION fixture_result_set_available_at() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  kickoff timestamptz;
BEGIN
  SELECT kickoff_at INTO STRICT kickoff FROM fixture WHERE id = NEW.fixture_id FOR SHARE;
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

CREATE TRIGGER odds_price_available_at
  BEFORE INSERT OR UPDATE ON odds_price
  FOR EACH ROW EXECUTE FUNCTION odds_price_set_available_at();

CREATE TRIGGER fixture_result_available_at
  BEFORE INSERT OR UPDATE ON fixture_result
  FOR EACH ROW EXECUTE FUNCTION fixture_result_set_available_at();

-- A kickoff change rewrites the fixture's rows, so the triggers above recompute available_at;
-- a result that would no longer be after kickoff raises and rolls the change back.
CREATE FUNCTION fixture_recompute_available_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE odds_price SET available_at = available_at WHERE fixture_id = NEW.id;
  UPDATE fixture_result SET available_at = available_at WHERE fixture_id = NEW.id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER fixture_kickoff_moved
  AFTER UPDATE OF kickoff_at ON fixture
  FOR EACH ROW WHEN (OLD.kickoff_at IS DISTINCT FROM NEW.kickoff_at)
  EXECUTE FUNCTION fixture_recompute_available_at();

-- Rows written before these triggers get the same rule.
UPDATE odds_price SET available_at = available_at;
UPDATE fixture_result SET available_at = available_at;

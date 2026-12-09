import type { Prisma } from "../../../../generated/prisma/client.ts";
import type { Db } from "../../../../platform/db/index.ts";
import type {
  CaptureRecords,
  CollectedFixture,
  CollectedOddsStore,
  FixtureRef,
  RejectedCapture,
  SaveOutcome,
} from "../../application/import-collected-odds.ts";
import { moveKickoff } from "../prisma-fixture-records.ts";

type Tx = Prisma.TransactionClient;
type Created = SaveOutcome["created"];
type LockedFixture = {
  id: string;
  kickoffAt: Date;
  championshipId: string;
  homeTeamId: string;
  awayTeamId: string;
};
type Rejection = Omit<RejectedCapture, "captureId">;

// One import writes at a time, so two runs never create the same team or fixture twice.
const IMPORT_LOCK = "fixtures.import-collected-odds";

export function createCollectedOddsStore(db: Db): CollectedOddsStore {
  return {
    save: (batch, rejected, importedAt) =>
      db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${IMPORT_LOCK}))`;
          const outcome = await saveBatch(tx, batch, importedAt);
          await logCaptures(tx, batch, [...rejected, ...outcome.rejected], importedAt);
          return outcome;
        },
        { timeout: 120_000 },
      ),
  };
}

const refKey = (ref: FixtureRef) => `${ref.source}\u0000${ref.externalId}`;
const fixtureKey = (fixture: CollectedFixture) => refKey(fixture.refs[0]);

async function saveBatch(tx: Tx, batch: CaptureRecords[], importedAt: Date): Promise<SaveOutcome> {
  const distinct = new Map<string, CollectedFixture>();
  for (const { fixture } of batch) distinct.set(fixtureKey(fixture), fixture);
  const created: Created = { championships: [], teams: [] };
  const refused = new Map<string, Rejection>();

  const known = new Map<string, string>();
  for (const [key, fixture] of distinct) {
    const refs = await tx.fixtureRef.findMany({
      where: { OR: fixture.refs },
      select: { fixtureId: true },
    });
    const ids = [...new Set(refs.map((ref) => ref.fixtureId))];
    if (ids.length > 1)
      refused.set(key, {
        reason: "fixture refs point to different fixtures",
        retryable: false,
        level: "error",
        issues: { fixtureIds: ids },
      });
    else if (ids[0] !== undefined) known.set(key, ids[0]);
  }
  const locked = await lockFixtures(tx, [...new Set(known.values())]);

  const fixtureIds = new Map<string, string>();
  let fixtures = 0;
  for (const [key, fixture] of distinct) {
    if (refused.has(key)) continue;
    const current = locked.get(known.get(key) ?? "");
    if (current === undefined) {
      fixtureIds.set(key, await createFixture(tx, fixture, created));
      fixtures += 1;
      continue;
    }
    const refusal = await kickoffMoveRefusal(tx, current, fixture.kickoffAt);
    if (refusal) refused.set(key, refusal);
    else {
      fixtureIds.set(key, current.id);
      await updateFixture(tx, current, fixture, created);
    }
  }

  const rejected = batch
    .filter((records) => refused.has(fixtureKey(records.fixture)))
    .map((records) => ({
      captureId: records.captureId,
      ...(refused.get(fixtureKey(records.fixture)) as Rejection),
    }));
  const saved = batch.filter((records) => !refused.has(fixtureKey(records.fixture)));
  const fixtureOf = (records: CaptureRecords) =>
    fixtureIds.get(fixtureKey(records.fixture)) as string;

  // Insert-only; the database sets availableAt from the fixture's kickoff.
  const prices = await tx.oddsPrice.createMany({
    data: saved.flatMap((records) =>
      records.prices.map((price) => ({ ...price, fixtureId: fixtureOf(records), importedAt })),
    ),
    skipDuplicates: true,
  });
  const results = await tx.fixtureResult.createMany({
    data: saved.flatMap((records) =>
      records.result ? [{ ...records.result, fixtureId: fixtureOf(records), importedAt }] : [],
    ),
    skipDuplicates: true,
  });
  return { fixtures, prices: prices.count, results: results.count, rejected, created };
}

/**
 * Locks the known fixtures in id order, so writers cannot deadlock (packages/core/AGENTS.md,
 * "Write fixtures data"), and reads them once.
 */
async function lockFixtures(tx: Tx, ids: string[]) {
  const rows = await tx.$queryRaw<LockedFixture[]>`
    SELECT id::text AS id, kickoff_at AS "kickoffAt", championship_id::text AS "championshipId",
           home_team_id::text AS "homeTeamId", away_team_id::text AS "awayTeamId"
    FROM fixture WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
  return new Map(rows.map((row) => [row.id, row]));
}

/** Records each capture of the batch as imported or rejected; a retried one is overwritten. */
async function logCaptures(
  tx: Tx,
  batch: CaptureRecords[],
  rejected: RejectedCapture[],
  importedAt: Date,
) {
  const refused = new Set(rejected.map((capture) => capture.captureId));
  const rows = [
    ...batch
      .filter((records) => !refused.has(records.captureId))
      .map((records) => ({
        captureId: records.captureId,
        reason: null,
        retryable: false,
        issues: null,
      })),
    ...rejected.map(({ captureId, reason, retryable, issues }) => ({
      captureId,
      reason,
      retryable,
      issues: issues === undefined ? null : toJson(issues),
    })),
  ];
  if (rows.length === 0) return;
  await tx.$executeRaw`
    INSERT INTO collected_capture_import
      (capture_id, outcome, reason, retryable, issues, imported_at)
    SELECT id, CASE WHEN reason IS NULL THEN 'imported' ELSE 'rejected' END, reason, retryable,
           issues::jsonb, ${importedAt}
    FROM unnest(${rows.map((row) => String(row.captureId))}::bigint[],
                ${rows.map((row) => row.reason)}::text[],
                ${rows.map((row) => row.retryable)}::boolean[],
                ${rows.map((row) => row.issues)}::text[]) AS log(id, reason, retryable, issues)
    ON CONFLICT (capture_id) DO UPDATE SET outcome = EXCLUDED.outcome, reason = EXCLUDED.reason,
      retryable = EXCLUDED.retryable, issues = EXCLUDED.issues,
      imported_at = EXCLUDED.imported_at`;
}

/** JSON text for the log; IDs are bigints, which JSON.stringify refuses. */
const toJson = (value: unknown) =>
  JSON.stringify(value, (_key, item) => (typeof item === "bigint" ? String(item) : item));

/**
 * Why the fixture's kickoff cannot move, or null. The database refuses a move that leaves a result
 * received at or before kickoff; checked first so one such fixture does not fail the whole batch.
 */
async function kickoffMoveRefusal(
  tx: Tx,
  current: LockedFixture,
  kickoffAt: Date,
): Promise<Rejection | null> {
  if (current.kickoffAt.getTime() === kickoffAt.getTime()) return null;
  const result = await tx.fixtureResult.findFirst({
    where: { fixtureId: current.id, receivedAt: { lte: kickoffAt } },
    select: { id: true },
  });
  if (result === null) return null;
  return {
    reason: "kickoff move refused: a result was received by the new kickoff",
    retryable: true,
    level: "error",
    issues: { fixtureId: current.id, kickoffAt: current.kickoffAt, newKickoffAt: kickoffAt },
  };
}

async function identity(tx: Tx, fixture: CollectedFixture, created: Created) {
  return {
    championshipId: await championshipId(tx, fixture.nameSource, fixture.championship, created),
    homeTeamId: await teamId(tx, fixture.nameSource, fixture.homeTeam, created),
    awayTeamId: await teamId(tx, fixture.nameSource, fixture.awayTeam, created),
  };
}

async function createFixture(tx: Tx, fixture: CollectedFixture, created: Created): Promise<string> {
  const row = await tx.fixture.create({
    data: {
      ...(await identity(tx, fixture, created)),
      kickoffAt: fixture.kickoffAt,
      refs: { create: fixture.refs },
    },
    select: { id: true },
  });
  return row.id;
}

/**
 * A known fixture takes the latest championship, teams and kickoff its source gave: fixtures are
 * not filtered by asOf (ADR-011). A new kickoff goes through moveKickoff, which moves availableAt.
 */
async function updateFixture(
  tx: Tx,
  current: LockedFixture,
  fixture: CollectedFixture,
  created: Created,
) {
  await tx.fixtureRef.createMany({
    data: fixture.refs.map((ref) => ({ ...ref, fixtureId: current.id })),
    skipDuplicates: true,
  });
  const names = await identity(tx, fixture, created);
  if (
    current.championshipId !== names.championshipId ||
    current.homeTeamId !== names.homeTeamId ||
    current.awayTeamId !== names.awayTeamId
  )
    await tx.fixture.update({ where: { id: current.id }, data: names, select: { id: true } });
  if (current.kickoffAt.getTime() !== fixture.kickoffAt.getTime())
    await moveKickoff(tx, current.id, fixture.kickoffAt);
}

async function championshipId(
  tx: Tx,
  source: string,
  sourceName: string,
  created: Created,
): Promise<string> {
  const alias = await tx.championshipAlias.findUnique({
    where: { source_sourceName: { source, sourceName } },
  });
  if (alias) return alias.championshipId;
  const row = await tx.championship.create({
    data: { name: sourceName, aliases: { create: { source, sourceName } } },
  });
  created.championships.push(sourceName);
  return row.id;
}

async function teamId(
  tx: Tx,
  source: string,
  sourceName: string,
  created: Created,
): Promise<string> {
  const alias = await tx.teamAlias.findUnique({
    where: { source_sourceName: { source, sourceName } },
  });
  if (alias) return alias.teamId;
  const row = await tx.team.create({
    data: { name: sourceName, aliases: { create: { source, sourceName } } },
  });
  created.teams.push(sourceName);
  return row.id;
}

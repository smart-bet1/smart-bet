import type { Prisma } from "../../../../generated/prisma/client.ts";
import type { Db } from "../../../../platform/db/index.ts";
import type {
  CaptureRecords,
  CollectedFixture,
  CollectedOddsStore,
  ImportCounts,
  RejectedCapture,
} from "../../application/import-collected-odds.ts";
import { moveKickoff } from "../prisma-fixture-records.ts";
import { SOURCE_RECORD_PREFIX } from "./reader.ts";

type Tx = Prisma.TransactionClient;

// One import writes at a time, so two runs never create the same team or fixture twice.
const IMPORT_LOCK = "fixtures.import-collected-odds";

export function createCollectedOddsStore(db: Db): CollectedOddsStore {
  return {
    lastImportedCaptureId: async () => {
      // Rows are inserted in capture order, so the newest imported row holds the highest capture
      // ID; walking the primary key backwards finds it without scanning every price.
      const [row] = await db.$queryRaw<{ capture_id: bigint | null }[]>`
        SELECT max(capture_id) AS capture_id FROM (
          (SELECT split_part(source_record, ':', 3)::bigint AS capture_id FROM odds_price
           WHERE starts_with(source_record, ${SOURCE_RECORD_PREFIX})
           ORDER BY odds_price.id DESC LIMIT 1)
          UNION ALL
          (SELECT split_part(source_record, ':', 3)::bigint AS capture_id FROM fixture_result
           WHERE starts_with(source_record, ${SOURCE_RECORD_PREFIX})
           ORDER BY fixture_result.id DESC LIMIT 1)
        ) latest`;
      return row?.capture_id ?? 0n;
    },
    save: (batch, importedAt) =>
      db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${IMPORT_LOCK}))`;
          return saveBatch(tx, batch, importedAt);
        },
        { timeout: 120_000 },
      ),
  };
}

async function saveBatch(
  tx: Tx,
  batch: CaptureRecords[],
  importedAt: Date,
): Promise<ImportCounts & { rejected: RejectedCapture[] }> {
  const distinct = new Map<string, CollectedFixture>();
  for (const { fixture } of batch) distinct.set(refKey(fixture.refs[0]), fixture);
  const known = new Map<string, string>();
  for (const [key, fixture] of distinct) {
    const ref = await tx.fixtureRef.findFirst({
      where: { OR: fixture.refs },
      select: { fixtureId: true },
    });
    if (ref) known.set(key, ref.fixtureId);
  }
  // Several fixtures in one transaction: lock them in id order, so writers cannot deadlock
  // (packages/core/AGENTS.md, "Write fixtures data").
  const lockedIds = [...new Set(known.values())];
  await tx.$queryRaw`
    SELECT id FROM fixture WHERE id = ANY(${lockedIds}::uuid[]) ORDER BY id FOR UPDATE`;

  const fixtureIds = new Map<string, string>();
  const refused = new Map<string, unknown>();
  let fixtures = 0;
  for (const [key, fixture] of distinct) {
    const existing = known.get(key);
    if (existing === undefined) {
      fixtureIds.set(key, await createFixture(tx, fixture));
      fixtures += 1;
      continue;
    }
    const refusal = await kickoffMoveRefusal(tx, existing, fixture.kickoffAt);
    if (refusal) refused.set(key, refusal);
    else {
      fixtureIds.set(key, existing);
      await updateFixture(tx, existing, fixture);
    }
  }
  const rejected = batch
    .filter((records) => refused.has(refKey(records.fixture.refs[0])))
    .map((records) => ({
      captureId: records.captureId,
      reason: "kickoff move refused: a result was received by the new kickoff",
      issues: refused.get(refKey(records.fixture.refs[0])),
    }));
  const saved = batch.filter((records) => !refused.has(refKey(records.fixture.refs[0])));
  const fixtureOf = (records: CaptureRecords) =>
    fixtureIds.get(refKey(records.fixture.refs[0])) as string;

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
  return { fixtures, prices: prices.count, results: results.count, rejected };
}

const refKey = (ref: { source: string; externalId: string } | undefined) =>
  `${ref?.source}\u0000${ref?.externalId}`;

/**
 * Why the fixture's kickoff cannot move, or null. The database refuses a move that leaves a result
 * received at or before kickoff; checked first so one such fixture does not fail the whole batch.
 */
async function kickoffMoveRefusal(tx: Tx, fixtureId: string, kickoffAt: Date) {
  const current = await tx.fixture.findUniqueOrThrow({
    where: { id: fixtureId },
    select: { kickoffAt: true },
  });
  if (current.kickoffAt.getTime() === kickoffAt.getTime()) return null;
  const result = await tx.fixtureResult.findFirst({
    where: { fixtureId, receivedAt: { lte: kickoffAt } },
    select: { id: true },
  });
  return result && { fixtureId, kickoffAt: current.kickoffAt, newKickoffAt: kickoffAt };
}

async function identity(tx: Tx, fixture: CollectedFixture) {
  return {
    championshipId: await championshipId(tx, fixture.nameSource, fixture.championship),
    homeTeamId: await teamId(tx, fixture.nameSource, fixture.homeTeam),
    awayTeamId: await teamId(tx, fixture.nameSource, fixture.awayTeam),
  };
}

async function createFixture(tx: Tx, fixture: CollectedFixture): Promise<string> {
  const created = await tx.fixture.create({
    data: {
      ...(await identity(tx, fixture)),
      kickoffAt: fixture.kickoffAt,
      refs: { create: fixture.refs },
    },
    select: { id: true },
  });
  return created.id;
}

/**
 * A known fixture takes the latest championship, teams and kickoff its source gave: fixtures are
 * not filtered by asOf (ADR-011). A new kickoff goes through moveKickoff, which moves availableAt.
 */
async function updateFixture(tx: Tx, fixtureId: string, fixture: CollectedFixture) {
  await tx.fixtureRef.createMany({
    data: fixture.refs.map((ref) => ({ ...ref, fixtureId })),
    skipDuplicates: true,
  });
  const names = await identity(tx, fixture);
  const current = await tx.fixture.findUniqueOrThrow({ where: { id: fixtureId } });
  if (
    current.championshipId !== names.championshipId ||
    current.homeTeamId !== names.homeTeamId ||
    current.awayTeamId !== names.awayTeamId
  )
    await tx.fixture.update({ where: { id: fixtureId }, data: names, select: { id: true } });
  if (current.kickoffAt.getTime() !== fixture.kickoffAt.getTime())
    await moveKickoff(tx, fixtureId, fixture.kickoffAt);
}

async function championshipId(tx: Tx, source: string, sourceName: string): Promise<string> {
  const alias = await tx.championshipAlias.findUnique({
    where: { source_sourceName: { source, sourceName } },
  });
  if (alias) return alias.championshipId;
  const created = await tx.championship.create({
    data: { name: sourceName, aliases: { create: { source, sourceName } } },
  });
  return created.id;
}

async function teamId(tx: Tx, source: string, sourceName: string): Promise<string> {
  const alias = await tx.teamAlias.findUnique({
    where: { source_sourceName: { source, sourceName } },
  });
  if (alias) return alias.teamId;
  const created = await tx.team.create({
    data: { name: sourceName, aliases: { create: { source, sourceName } } },
  });
  return created.id;
}

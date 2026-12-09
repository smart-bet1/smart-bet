import type { Prisma } from "../../../../generated/prisma/client.ts";
import type { Db } from "../../../../platform/db/index.ts";
import type {
  CaptureRecords,
  CollectedFixture,
  CollectedOddsStore,
  ImportCounts,
} from "../../application/import-collected-odds.ts";
import { RESULT_KNOWN_AFTER_KICKOFF_MS } from "../../domain/availability.ts";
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

async function saveBatch(tx: Tx, batch: CaptureRecords[], importedAt: Date): Promise<ImportCounts> {
  const fixtureIds = new Map<string, string>();
  let fixtures = 0;
  for (const { fixture } of batch) {
    const key = refKey(fixture.refs[0]);
    if (fixtureIds.has(key)) continue;
    const { id, created } = await upsertFixture(tx, fixture);
    fixtureIds.set(key, id);
    if (created) fixtures += 1;
  }
  const fixtureOf = (records: CaptureRecords) =>
    fixtureIds.get(refKey(records.fixture.refs[0])) as string;

  const prices = await tx.oddsPrice.createMany({
    data: batch.flatMap((records) =>
      records.prices.map((price) => ({ ...price, fixtureId: fixtureOf(records), importedAt })),
    ),
    skipDuplicates: true,
  });
  const results = await tx.fixtureResult.createMany({
    data: batch.flatMap((records) =>
      records.result ? [{ ...records.result, fixtureId: fixtureOf(records), importedAt }] : [],
    ),
    skipDuplicates: true,
  });
  return { fixtures, prices: prices.count, results: results.count };
}

const refKey = (ref: { source: string; externalId: string } | undefined) =>
  `${ref?.source}\u0000${ref?.externalId}`;

/**
 * Finds the fixture by any of its refs, or creates it. A known fixture takes the latest
 * championship, teams and kickoff its source gave: fixtures are not filtered by asOf (ADR-011).
 */
async function upsertFixture(tx: Tx, fixture: CollectedFixture) {
  const data = {
    championshipId: await championshipId(tx, fixture.nameSource, fixture.championship),
    homeTeamId: await teamId(tx, fixture.nameSource, fixture.homeTeam),
    awayTeamId: await teamId(tx, fixture.nameSource, fixture.awayTeam),
    kickoffAt: fixture.kickoffAt,
  };
  const known = await tx.fixtureRef.findFirst({
    where: { OR: fixture.refs },
    select: { fixture: true },
  });
  if (known === null) {
    const created = await tx.fixture.create({
      data: { ...data, refs: { create: fixture.refs } },
      select: { id: true },
    });
    return { id: created.id, created: true };
  }
  const current = known.fixture;
  await tx.fixtureRef.createMany({
    data: fixture.refs.map((ref) => ({ ...ref, fixtureId: current.id })),
    skipDuplicates: true,
  });
  const { kickoffAt, ...names } = data;
  if (
    current.championshipId !== names.championshipId ||
    current.homeTeamId !== names.homeTeamId ||
    current.awayTeamId !== names.awayTeamId
  )
    await tx.fixture.update({ where: { id: current.id }, data: names });
  if (current.kickoffAt.getTime() !== kickoffAt.getTime())
    await moveKickoff(tx, current.id, kickoffAt);
  return { id: current.id, created: false };
}

/**
 * A new kickoff moves when the fixture's records count as known: prices by kickoff at the latest,
 * results once the match could have ended (domain/availability.ts, in SQL).
 */
async function moveKickoff(tx: Tx, fixtureId: string, kickoffAt: Date) {
  await tx.fixture.update({ where: { id: fixtureId }, data: { kickoffAt } });
  await tx.$executeRaw`
    UPDATE odds_price SET available_at = least(received_at, ${kickoffAt})
    WHERE fixture_id = ${fixtureId}::uuid`;
  await tx.$executeRaw`
    UPDATE fixture_result
    SET available_at = least(received_at, ${kickoffAt}::timestamptz + ${RESULT_KNOWN_AFTER_KICKOFF_MS} * interval '1 millisecond')
    WHERE fixture_id = ${fixtureId}::uuid`;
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

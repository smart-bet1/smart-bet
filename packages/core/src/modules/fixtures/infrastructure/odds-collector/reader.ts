import { z } from "zod";
import type { Db } from "../../../../platform/db/index.ts";
import type {
  CaptureBatch,
  CollectedCapture,
  CollectedFixture,
  CollectedOddsSource,
  RejectedCapture,
} from "../../application/import-collected-odds.ts";
import { SOURCE_ORDER } from "../../domain/availability.ts";

// The only code that reads the ingestion service's tables (docs/adr/011-odds-collector-ingestion.md,
// "Reading it here"). Their definitions are copied in collector-schema.sql for the tests.

export const SOURCE_RECORD_PREFIX = "odds_collector:capture:";
/** fixture_ref source under which the collector's own fixture ID is kept. */
export const COLLECTOR_REF_SOURCE = "odds_collector";
const ODDS_HISTORY_HOST = "oddshistory.io";
const ODDS_HISTORY_SOURCE = "odds_history";

const captureRow = z.object({
  id: z.bigint().positive(),
  fixture_id: z.uuid(),
  provider: z.string().min(1),
  external_id: z.string().min(1),
  source_url: z.url({ protocol: /^https?$/ }),
  competition: z.string().min(1),
  bookmaker: z.string().min(1).nullable(),
  quote_phase: z.string().nullable(),
  kickoff_at: z.date().nullable(),
  home_team: z.string().min(1),
  away_team: z.string().min(1),
  home_goals: z.number().int().nonnegative().nullable(),
  away_goals: z.number().int().nonnegative().nullable(),
  received_at: z.date(),
});
type CaptureRow = z.infer<typeof captureRow>;

const oddsRow = z.object({
  capture_id: z.bigint(),
  market: z.string().min(1),
  line: z.string(),
  selection: z.string().min(1),
  // numeric(9,4) as text: kept exact, never a JS number.
  price: z.string().regex(/^\d{1,5}\.\d{4}$/),
});
type OddsRow = z.infer<typeof oddsRow>;

const identityRow = z.object({
  id: z.bigint(),
  fixture_id: z.string(),
  provider: z.string(),
  source_url: z.string(),
  competition: z.string().min(1),
  home_team: z.string().min(1),
  away_team: z.string().min(1),
  kickoff_at: z.date(),
});

const KNOWN_SOURCES: readonly string[] = SOURCE_ORDER;

/** The stored form of a line: "" for a market without one. Throws on anything else. */
export function canonicalLine(raw: string | null): string {
  if (raw === null || raw === "") return "";
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(raw)) throw new Error(`invalid line ${JSON.stringify(raw)}`);
  return raw;
}

/** Decimal odds above 1, compared as text so no float rounding is involved. */
function isAboveOne(price: string): boolean {
  const [whole = "0", fraction = ""] = price.split(".");
  const units = BigInt(whole);
  return units > 1n || (units === 1n && /[1-9]/.test(fraction));
}

/** "odds_history" for a page of Odds History, else the provider the collector stored. */
export function captureSource(sourceUrl: string, provider: string): string {
  const host = URL.parse(sourceUrl)?.hostname ?? "";
  return host === ODDS_HISTORY_HOST || host.endsWith(`.${ODDS_HISTORY_HOST}`)
    ? ODDS_HISTORY_SOURCE
    : provider;
}

// Collector writes commit out of ID order under concurrency; reading only captures this old
// keeps a later-committed lower ID from falling behind the cursor.
const SETTLE_INTERVAL = "5 minutes";

export function createOddsCollectorReader(db: Db): CollectedOddsSource {
  return {
    read: async (after, limit) => {
      const raw = await db.$queryRaw<unknown[]>`
        SELECT c.id, c.fixture_id::text AS fixture_id, f.provider, f.external_id, c.source_url,
               c.competition, c.bookmaker, c.quote_phase, c.kickoff_at, c.home_team, c.away_team,
               c.home_goals, c.away_goals, c.received_at
        FROM odds_collector.fixture_capture c
        JOIN odds_collector.fixture f ON f.id = c.fixture_id
        WHERE c.id > ${after} AND c.received_at < now() - ${SETTLE_INTERVAL}::interval
        ORDER BY c.id
        LIMIT ${limit}`;
      const last = raw.at(-1) as { id?: unknown } | undefined;
      if (last === undefined) return { captures: [], rejected: [], lastCaptureId: null };
      const lastCaptureId = BigInt(last.id as bigint);
      const odds = await readOdds(db, after, lastCaptureId);
      const identities = await readIdentities(db, after, lastCaptureId);
      return toBatch(raw, odds, identities, lastCaptureId);
    },
  };
}

async function readOdds(db: Db, after: bigint, last: bigint) {
  const rows = await db.$queryRaw<unknown[]>`
    SELECT capture_id, market, line, selection, price::text AS price
    FROM odds_collector.odds
    WHERE capture_id > ${after} AND capture_id <= ${last}`;
  const byCapture = new Map<bigint, unknown[]>();
  for (const row of rows) {
    const id = (row as { capture_id: bigint }).capture_id;
    byCapture.set(id, [...(byCapture.get(id) ?? []), row]);
  }
  return byCapture;
}

/**
 * Each fixture's championship, teams and kickoff as its provider last stated them: other sources
 * name teams differently ("Newcastle United" for "Newcastle Utd").
 */
async function readIdentities(db: Db, after: bigint, last: bigint) {
  const rows = await db.$queryRaw<unknown[]>`
    SELECT c.id, c.fixture_id::text AS fixture_id, f.provider, c.source_url, c.competition,
           c.home_team, c.away_team, c.kickoff_at
    FROM odds_collector.fixture_capture c
    JOIN odds_collector.fixture f ON f.id = c.fixture_id
    WHERE c.kickoff_at IS NOT NULL AND c.fixture_id IN (
      SELECT fixture_id FROM odds_collector.fixture_capture WHERE id > ${after} AND id <= ${last}
    )
    ORDER BY c.id DESC`;
  const identities = new Map<string, Omit<CollectedFixture, "refs">>();
  for (const value of rows) {
    const row = identityRow.parse(value);
    if (identities.has(row.fixture_id)) continue;
    if (captureSource(row.source_url, row.provider) !== row.provider) continue;
    identities.set(row.fixture_id, {
      nameSource: row.provider,
      championship: row.competition,
      homeTeam: row.home_team,
      awayTeam: row.away_team,
      kickoffAt: row.kickoff_at,
    });
  }
  return identities;
}

function toBatch(
  raw: unknown[],
  odds: Map<bigint, unknown[]>,
  identities: Map<string, Omit<CollectedFixture, "refs">>,
  lastCaptureId: bigint,
): CaptureBatch {
  const captures: CollectedCapture[] = [];
  const rejected: RejectedCapture[] = [];
  for (const value of raw) {
    const parsed = captureRow.safeParse(value);
    if (!parsed.success) {
      const id = (value as { id?: unknown }).id;
      rejected.push({
        captureId: typeof id === "bigint" ? id : -1n,
        reason: "invalid capture",
        issues: z.flattenError(parsed.error).fieldErrors,
      });
      continue;
    }
    const outcome = toCapture(parsed.data, odds.get(parsed.data.id) ?? [], identities);
    if ("reason" in outcome) rejected.push(outcome);
    else captures.push(outcome);
  }
  return { captures, rejected, lastCaptureId };
}

function readPrices(
  oddsRows: unknown[],
): { rows: OddsRow[] } | { reason: string; issues: unknown } {
  const rows: OddsRow[] = [];
  for (const value of oddsRows) {
    const price = oddsRow.safeParse(value);
    if (!price.success)
      return { reason: "invalid price", issues: z.flattenError(price.error).fieldErrors };
    if (!isAboveOne(price.data.price))
      return { reason: "invalid price", issues: { price: price.data.price } };
    try {
      rows.push({ ...price.data, line: canonicalLine(price.data.line) });
    } catch {
      return { reason: "invalid line", issues: { line: price.data.line } };
    }
  }
  return { rows };
}

/** Maps one capture, or says why it is not imported. */
export function toCapture(
  row: CaptureRow,
  oddsRows: unknown[],
  identities: Map<string, Omit<CollectedFixture, "refs">>,
): CollectedCapture | RejectedCapture {
  const reject = (reason: string, issues?: unknown): RejectedCapture => ({
    captureId: row.id,
    reason,
    ...(issues === undefined ? {} : { issues }),
  });
  // Only pre-match prices until an ADR defines live data (ADR-011, "Reading it here").
  if (row.quote_phase !== null && row.quote_phase !== "closing")
    return reject("unsupported quote phase", { quotePhase: row.quote_phase });
  if (row.kickoff_at === null) return reject("no kickoff");
  const kickoffAt = row.kickoff_at;
  const identity = identities.get(row.fixture_id);
  if (identity === undefined) return reject("no provider capture with a kickoff for the fixture");
  const source = captureSource(row.source_url, row.provider);
  if (!KNOWN_SOURCES.includes(source)) return reject("unknown source", { source });
  // Closing prices are known to be pre-match only from Odds History.
  if (row.quote_phase === "closing" && source !== ODDS_HISTORY_SOURCE)
    return reject("unsupported quote phase", { quotePhase: row.quote_phase, source });
  const result =
    row.home_goals === null || row.away_goals === null
      ? null
      : { homeGoals: row.home_goals, awayGoals: row.away_goals };
  // A score taken by kickoff cannot be the final one; PrimaTips shows live scores
  // apart, and the collector stores none of them.
  if (result !== null && row.received_at.getTime() <= identity.kickoffAt.getTime())
    return reject("score received by kickoff");
  const prices = readPrices(oddsRows);
  if ("reason" in prices) return reject(prices.reason, prices.issues);
  return {
    captureId: row.id,
    sourceRecord: `${SOURCE_RECORD_PREFIX}${row.id}`,
    source,
    bookmaker: row.bookmaker,
    sourceUrl: row.source_url,
    receivedAt: row.received_at,
    kickoffAt,
    fixture: {
      ...identity,
      refs: [
        { source: row.provider, externalId: row.external_id },
        { source: COLLECTOR_REF_SOURCE, externalId: row.fixture_id },
      ],
    },
    prices: prices.rows.map(({ market, line, selection, price }) => ({
      market,
      line,
      outcome: selection,
      price,
    })),
    result,
  };
}

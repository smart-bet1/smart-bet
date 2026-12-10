import { z } from "zod";
import type { Db } from "../../../../platform/db/index.ts";
import type {
  CaptureBatch,
  CollectedCapture,
  CollectedFixture,
  CollectedOddsSource,
  CollectedPrice,
  DroppedPrice,
  RejectedCapture,
} from "../../application/import-collected-odds.ts";
import { canonicalLine } from "../../domain/line.ts";
import type { SOURCE_ORDER } from "../../domain/record-choice.ts";

// The only code that reads the ingestion service's tables (docs/adr/011-odds-collector-ingestion.md,
// "Reading it here"). Their definitions are copied in collector-schema.sql for the tests.

export const SOURCE_RECORD_PREFIX = "odds_collector:capture:";
/** fixture_ref source under which the collector's own fixture ID is kept. */
export const COLLECTOR_REF_SOURCE = "odds_collector";

type Source = (typeof SOURCE_ORDER)[number];

/**
 * Each page host the import takes, its source and the only phase its prices may have: PrimaTips'
 * pre-match averages carry none, Odds History's prices are one bookmaker's closing prices.
 */
const HOSTS: Record<string, { source: Source; phase: string | null }> = {
  "primatips.com": { source: "primatips", phase: null },
  "oddshistory.io": { source: "odds_history", phase: "closing" },
};

/**
 * Markets the import takes, with their outcomes and whether a line is required. An Asian
 * handicap line is quoted from the home side, as the collector stores it.
 */
const MARKETS: Record<string, { outcomes: readonly string[]; line: boolean }> = {
  "1x2": { outcomes: ["home", "draw", "away"], line: false },
  btts: { outcomes: ["yes", "no"], line: false },
  double_chance: { outcomes: ["home_or_draw", "away_or_draw"], line: false },
  totals: { outcomes: ["over", "under"], line: true },
  asian_handicap: { outcomes: ["home", "away"], line: true },
};

/**
 * Competitions the import takes. Results are taken as regular-time scores, true for these
 * leagues; a competition with extra time or penalties needs that checked before it is added
 * (docs/adr/011-odds-collector-ingestion.md, "When a record counts as known").
 */
const COMPETITIONS: readonly string[] = ["premier-league-england", "2-bundesliga-germany"];

// A data-sanity guard, not a product rule: Odds History is matched to PrimaTips by teams and date,
// so a kickoff this far off suggests the capture is attached to another match.
const KICKOFF_MISMATCH_MS = 36 * 60 * 60 * 1000;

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
  // numeric(9,4) as text, kept exact, never a JS number; readPrices checks its format.
  price: z.string(),
});
const PRICE_FORMAT = /^\d{1,5}\.\d{4}$/;

const identityRow = z.object({
  fixture_id: z.string(),
  provider: z.string(),
  source_url: z.string(),
  competition: z.string().min(1),
  home_team: z.string().min(1),
  away_team: z.string().min(1),
  kickoff_at: z.date(),
});

type Identity = Omit<CollectedFixture, "refs">;

/** The source of a page by its host, "www." aside; null for a host the import does not take. */
export function captureSource(sourceUrl: string) {
  const host = (URL.parse(sourceUrl)?.hostname ?? "").replace(/^www\./, "");
  return HOSTS[host] ?? null;
}

/** Decimal odds above 1, compared as text so no float rounding is involved. */
function isAboveOne(price: string): boolean {
  const [whole = "0", fraction = ""] = price.split(".");
  const units = BigInt(whole);
  return units > 1n || (units === 1n && /[1-9]/.test(fraction));
}

export function createOddsCollectorReader(db: Db): CollectedOddsSource {
  return {
    read: async (after, limit) => {
      // No high-water mark: a lower ID that commits after a higher one is still read next run.
      // The cost is an anti-join of every capture against the log on each run; a low-water mark
      // can come when that grows slow.
      const raw = await db.$queryRaw<unknown[]>`
        SELECT c.id, c.fixture_id::text AS fixture_id, f.provider, f.external_id, c.source_url,
               c.competition, c.bookmaker, c.quote_phase, c.kickoff_at, c.home_team, c.away_team,
               c.home_goals, c.away_goals, c.received_at
        FROM odds_collector.fixture_capture c
        JOIN odds_collector.fixture f ON f.id = c.fixture_id
        WHERE c.id > ${after} AND NOT EXISTS (
          SELECT FROM collected_capture_import i WHERE i.capture_id = c.id AND NOT i.retryable)
        ORDER BY c.id
        LIMIT ${limit}`;
      const last = raw.at(-1) as { id?: unknown } | undefined;
      if (last === undefined)
        return { captures: [], rejected: [], dropped: [], lastCaptureId: null };
      const captureIds = raw.map((row) => rowId(row as { id?: unknown }));
      const fixtureIds = [
        ...new Set(raw.map((row) => String((row as { fixture_id?: unknown }).fixture_id))),
      ];
      const odds = await readOdds(db, captureIds);
      const identities = await readIdentities(db, fixtureIds);
      return toBatch(raw, odds, identities, rowId(last));
    },
  };
}

/** A capture's ID; a row without one means the collector's table changed, so fail loudly. */
function rowId(row: { id?: unknown }): bigint {
  if (typeof row.id !== "bigint") throw new Error("odds_collector capture row without a bigint id");
  return row.id;
}

/**
 * The odds of exactly these captures. The collector writes a capture and its odds in one
 * transaction, so a capture that is visible has all of them
 * (https://github.com/smart-bet1/odds-collector/blob/505c022/src/web/store.js).
 */
export async function readOdds(db: Db, captureIds: readonly bigint[]) {
  const rows = await db.$queryRaw<unknown[]>`
    SELECT capture_id, market, line, selection, price::text AS price
    FROM odds_collector.odds
    WHERE capture_id = ANY(${captureIds.map(String)}::bigint[])`;
  const byCapture = new Map<bigint, unknown[]>();
  for (const row of rows) {
    const id = (row as { capture_id: bigint }).capture_id;
    const list = byCapture.get(id);
    if (list) list.push(row);
    else byCapture.set(id, [row]);
  }
  return byCapture;
}

/**
 * Each fixture's championship, teams and kickoff as its provider last stated them: other sources
 * name teams differently ("Newcastle United" for "Newcastle Utd"). Invalid rows are skipped; a
 * fixture left without one gets a retryable rejection.
 */
async function readIdentities(db: Db, fixtureIds: readonly string[]) {
  // Only pages on the provider's own host give a fixture's identity.
  const hosts = Object.keys(HOSTS);
  const hostSources = hosts.map((host) => HOSTS[host]?.source);
  const rows = await db.$queryRaw<unknown[]>`
    SELECT DISTINCT ON (c.fixture_id) c.fixture_id::text AS fixture_id, f.provider,
           c.source_url, c.competition, c.home_team, c.away_team, c.kickoff_at
    FROM odds_collector.fixture_capture c
    JOIN odds_collector.fixture f ON f.id = c.fixture_id
    JOIN unnest(${hosts}::text[], ${hostSources}::text[]) AS h(host, source)
      ON h.source = f.provider
      AND substring(c.source_url from '^https?://(?:www\.)?([^/:?#]+)') = h.host
    WHERE c.kickoff_at IS NOT NULL AND c.fixture_id = ANY(${fixtureIds}::uuid[])
    ORDER BY c.fixture_id, c.received_at DESC, c.id DESC`;
  const identities = new Map<string, Identity>();
  for (const value of rows) {
    const parsed = identityRow.safeParse(value);
    if (!parsed.success) continue;
    const row = parsed.data;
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
  identities: Map<string, Identity>,
  lastCaptureId: bigint,
): CaptureBatch {
  const captures: CollectedCapture[] = [];
  const rejected: RejectedCapture[] = [];
  const dropped: DroppedPrice[] = [];
  for (const value of raw) {
    const parsed = captureRow.safeParse(value);
    if (!parsed.success) {
      rejected.push({
        captureId: rowId(value as { id?: unknown }),
        ...schemaDrift("invalid capture", z.flattenError(parsed.error).fieldErrors),
      });
      continue;
    }
    const outcome = toCapture(parsed.data, odds.get(parsed.data.id) ?? [], identities);
    if ("reason" in outcome) rejected.push(outcome);
    else {
      captures.push(outcome.capture);
      dropped.push(...outcome.dropped);
    }
  }
  return { captures, rejected, dropped, lastCaptureId };
}

type Refusal = Omit<RejectedCapture, "captureId">;

/** The collector's data changed shape: retried once the import is extended, and flagged. */
const schemaDrift = (reason: string, issues?: unknown): Refusal => ({
  reason,
  retryable: true,
  level: "error",
  ...(issues === undefined ? {} : { issues }),
});

/** One price row checked against the markets the import takes; a string says why it is dropped. */
function readPrice(parsed: z.infer<typeof oddsRow>): CollectedPrice | { drop: string } {
  const { market, line, selection, price } = parsed;
  const known = MARKETS[market];
  if (known === undefined) return { drop: "unknown market" };
  if (!known.outcomes.includes(selection)) return { drop: "unknown outcome" };
  let stored: string;
  try {
    stored = canonicalLine(line);
  } catch {
    return { drop: "invalid line" };
  }
  if ((stored !== "") !== known.line)
    return { drop: known.line ? "line missing" : "unexpected line" };
  return { market, line: stored, outcome: selection, price };
}

/**
 * The capture's prices; a price of a market, outcome or line the import does not take is dropped
 * on its own. A row that fails validation, a price not above 1 or a repeated outcome refuses the
 * whole capture.
 */
function readPrices(
  captureId: bigint,
  oddsRows: unknown[],
): { prices: CollectedPrice[]; dropped: DroppedPrice[] } | Refusal {
  const prices: CollectedPrice[] = [];
  const dropped: DroppedPrice[] = [];
  const seen = new Set<string>();
  for (const value of oddsRows) {
    const parsed = oddsRow.safeParse(value);
    if (!parsed.success)
      return schemaDrift("invalid price row", z.flattenError(parsed.error).fieldErrors);
    // Which prices are taken is decided first, so a bad price in a dropped market is harmless.
    const price = readPrice(parsed.data);
    if ("drop" in price) {
      const { market, line, selection } = parsed.data;
      dropped.push({ captureId, reason: price.drop, issues: { market, line, outcome: selection } });
      continue;
    }
    if (!PRICE_FORMAT.test(price.price))
      return schemaDrift("invalid price row", { price: price.price });
    if (!isAboveOne(price.price))
      return { reason: "price not above 1", retryable: false, issues: { price: price.price } };
    const key = `${price.market}\u0000${price.line}\u0000${price.outcome}`;
    if (seen.has(key))
      return {
        reason: "repeated price",
        retryable: false,
        level: "error",
        issues: { market: price.market, line: price.line, outcome: price.outcome },
      };
    seen.add(key);
    prices.push(price);
  }
  return { prices, dropped };
}

type Host = NonNullable<ReturnType<typeof captureSource>>;

/** Why a capture cannot be imported as it stands, before its prices are read. */
function refusal(row: CaptureRow, host: Host, identity: Identity | undefined): Refusal | null {
  // Only pre-match prices until an ADR defines live data (ADR-011, "Reading it here").
  if (row.quote_phase !== host.phase)
    return schemaDrift("unsupported quote phase", { quotePhase: row.quote_phase });
  if (row.kickoff_at === null) return { reason: "no kickoff", retryable: false };
  if (identity === undefined)
    return { reason: "no provider capture with a kickoff for the fixture", retryable: true };
  if (!COMPETITIONS.includes(identity.championship))
    return {
      reason:
        "competition not allow-listed; check its results are regular-time scores before adding",
      retryable: true,
      level: "error",
      group: identity.championship,
      issues: { competition: identity.championship },
    };
  const apart = Math.abs(row.kickoff_at.getTime() - identity.kickoffAt.getTime());
  if (host.source === "odds_history" && apart > KICKOFF_MISMATCH_MS)
    return {
      reason: "kickoff differs from the provider's",
      retryable: true,
      level: "error",
      issues: { kickoffAt: row.kickoff_at, providerKickoffAt: identity.kickoffAt },
    };
  return null;
}

/**
 * The capture's final score, or null. Only the provider's own pages give results, and the
 * collector stores a score only from PrimaTips' result markup, never a live one
 * (https://github.com/smart-bet1/odds-collector/blob/505c022/src/web/primatips.js). A score by
 * kickoff cannot be final.
 */
function finalScore(
  row: CaptureRow,
  host: Host,
  identity: Identity,
): CollectedCapture["result"] | Refusal {
  if (host.source !== row.provider || row.home_goals === null || row.away_goals === null)
    return null;
  if (row.received_at.getTime() <= identity.kickoffAt.getTime())
    return { reason: "score received by kickoff", retryable: false };
  return { homeGoals: row.home_goals, awayGoals: row.away_goals };
}

/** Maps one capture, with the prices it drops, or says why it is not imported. */
export function toCapture(
  row: CaptureRow,
  oddsRows: unknown[],
  identities: Map<string, Identity>,
): { capture: CollectedCapture; dropped: DroppedPrice[] } | RejectedCapture {
  const reject = (refused: Refusal): RejectedCapture => ({ captureId: row.id, ...refused });
  const host = captureSource(row.source_url);
  if (host === null)
    return reject({
      ...schemaDrift("unknown source", { sourceUrl: row.source_url }),
      group: URL.parse(row.source_url)?.hostname ?? row.source_url,
    });
  const identity = identities.get(row.fixture_id);
  const refused = refusal(row, host, identity);
  if (refused !== null) return reject(refused);
  // Unreachable: refusal() rejects a capture without an identity; this narrows the type.
  if (identity === undefined) throw new Error(`capture ${row.id} has no fixture identity`);
  const result = finalScore(row, host, identity);
  if (result !== null && "reason" in result) return reject(result);
  const read = readPrices(row.id, oddsRows);
  if ("reason" in read) return reject(read);
  return {
    capture: {
      captureId: row.id,
      sourceRecord: `${SOURCE_RECORD_PREFIX}${row.id}`,
      source: host.source,
      bookmaker: row.bookmaker,
      sourceUrl: row.source_url,
      receivedAt: row.received_at,
      fixture: {
        ...identity,
        refs: [
          { source: row.provider, externalId: row.external_id },
          { source: COLLECTOR_REF_SOURCE, externalId: row.fixture_id },
        ],
      },
      prices: read.prices,
      result,
    },
    dropped: read.dropped,
  };
}

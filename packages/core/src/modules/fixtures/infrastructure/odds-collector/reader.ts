import { z } from "zod";
import type { Db } from "../../../../platform/db/index.ts";
import type {
  CaptureBatch,
  CollectedCapture,
  CollectedFixture,
  CollectedOddsSource,
  CollectedPrice,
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

// A data-sanity bound: Odds History is matched to PrimaTips by teams and date, so a kickoff this
// far off means the capture is attached to another match.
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
  // numeric(9,4) as text: exactly four decimals, kept exact, never a JS number.
  price: z.string().regex(/^\d{1,5}\.\d{4}$/),
});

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
      if (last === undefined) return { captures: [], rejected: [], lastCaptureId: null };
      const lastCaptureId = rowId(last);
      const odds = await readOdds(db, after, lastCaptureId);
      const identities = await readIdentities(db, after, lastCaptureId);
      return toBatch(raw, odds, identities, lastCaptureId);
    },
  };
}

/** A capture's ID; a row without one means the collector's table changed, so fail loudly. */
function rowId(row: { id?: unknown }): bigint {
  if (typeof row.id !== "bigint") throw new Error("odds_collector capture row without a bigint id");
  return row.id;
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
 * name teams differently ("Newcastle United" for "Newcastle Utd"). Invalid rows are skipped; a
 * fixture left without one gets a retryable rejection.
 */
async function readIdentities(db: Db, after: bigint, last: bigint) {
  const rows = await db.$queryRaw<unknown[]>`
    SELECT c.fixture_id::text AS fixture_id, f.provider, c.source_url, c.competition,
           c.home_team, c.away_team, c.kickoff_at
    FROM odds_collector.fixture_capture c
    JOIN odds_collector.fixture f ON f.id = c.fixture_id
    WHERE c.kickoff_at IS NOT NULL AND c.fixture_id IN (
      SELECT fixture_id FROM odds_collector.fixture_capture WHERE id > ${after} AND id <= ${last}
    )
    ORDER BY c.id DESC`;
  const identities = new Map<string, Identity>();
  for (const value of rows) {
    const parsed = identityRow.safeParse(value);
    if (!parsed.success) continue;
    const row = parsed.data;
    if (identities.has(row.fixture_id)) continue;
    if (captureSource(row.source_url)?.source !== row.provider) continue;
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
  for (const value of raw) {
    const parsed = captureRow.safeParse(value);
    if (!parsed.success) {
      rejected.push({
        captureId: rowId(value as { id?: unknown }),
        reason: "invalid capture",
        retryable: false,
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

type Refusal = { reason: string; issues?: unknown };

/** One price row, checked against the markets the import takes. */
function readPrice(value: unknown): CollectedPrice | Refusal {
  const parsed = oddsRow.safeParse(value);
  if (!parsed.success)
    return { reason: "invalid price", issues: z.flattenError(parsed.error).fieldErrors };
  const { market, line, selection, price } = parsed.data;
  const known = MARKETS[market];
  if (known === undefined) return { reason: "unknown market", issues: { market } };
  if (!known.outcomes.includes(selection))
    return { reason: "unknown outcome", issues: { market, outcome: selection } };
  if (!isAboveOne(price)) return { reason: "invalid price", issues: { price } };
  let stored: string;
  try {
    stored = canonicalLine(line);
  } catch {
    return { reason: "invalid line", issues: { market, line } };
  }
  if ((stored !== "") !== known.line)
    return { reason: known.line ? "line missing" : "unexpected line", issues: { market, line } };
  return { market, line: stored, outcome: selection, price };
}

function readPrices(oddsRows: unknown[]): { prices: CollectedPrice[] } | Refusal {
  const prices: CollectedPrice[] = [];
  for (const value of oddsRows) {
    const price = readPrice(value);
    if ("reason" in price) return price;
    prices.push(price);
  }
  return { prices };
}

type Host = NonNullable<ReturnType<typeof captureSource>>;

/** Why a capture cannot be imported as it stands, before its prices are read. */
function refusal(
  row: CaptureRow,
  host: Host,
  identity: Identity | undefined,
): (Refusal & { retryable?: true }) | null {
  // Only pre-match prices until an ADR defines live data (ADR-011, "Reading it here").
  if (row.quote_phase !== host.phase)
    return { reason: "unsupported quote phase", issues: { quotePhase: row.quote_phase } };
  if (row.kickoff_at === null) return { reason: "no kickoff", retryable: true };
  if (identity === undefined)
    return { reason: "no provider capture with a kickoff for the fixture", retryable: true };
  const apart = Math.abs(row.kickoff_at.getTime() - identity.kickoffAt.getTime());
  if (host.source === "odds_history" && apart > KICKOFF_MISMATCH_MS)
    return {
      reason: "kickoff differs from the provider's",
      issues: { kickoffAt: row.kickoff_at, providerKickoffAt: identity.kickoffAt },
    };
  // The collector stores only PrimaTips' final scores: its parser reads the result markup and
  // leaves a live match without one (smart-bet1/odds-collector src/web/primatips.js, 505c022).
  // The imported competitions are leagues, so that score is regular time; a competition with
  // extra time needs a check here before it is imported. A score by kickoff cannot be final.
  const scored = row.home_goals !== null && row.away_goals !== null;
  if (scored && row.received_at.getTime() <= identity.kickoffAt.getTime())
    return { reason: "score received by kickoff" };
  return null;
}

/** Maps one capture, or says why it is not imported. */
export function toCapture(
  row: CaptureRow,
  oddsRows: unknown[],
  identities: Map<string, Identity>,
): CollectedCapture | RejectedCapture {
  const reject = ({ reason, issues, retryable }: Refusal & { retryable?: true }) => ({
    captureId: row.id,
    reason,
    retryable: retryable === true,
    ...(issues === undefined ? {} : { issues }),
  });
  const host = captureSource(row.source_url);
  if (host === null)
    return reject({ reason: "unknown source", issues: { sourceUrl: row.source_url } });
  const identity = identities.get(row.fixture_id);
  const refused = refusal(row, host, identity);
  if (refused !== null) return reject(refused);
  // Unreachable: refusal() rejects a capture without an identity; this narrows the type.
  if (identity === undefined) throw new Error(`capture ${row.id} has no fixture identity`);
  const read = readPrices(oddsRows);
  if ("reason" in read) return reject(read);
  return {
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
    result:
      row.home_goals === null || row.away_goals === null
        ? null
        : { homeGoals: row.home_goals, awayGoals: row.away_goals },
  };
}

import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { OddsProvider } from "../application/ingest-day.ts";
import type { FixtureObservation, Quote } from "../domain/observation.ts";

const origin = "https://primatips.com";
const competitions = {
  "premier-league-england": { title: "Premier League", zone: "Europe/London" },
  "2-bundesliga-germany": { title: "2. Bundesliga", zone: "Europe/Berlin" },
} as const;
const competitionSchema = z.enum(["premier-league-england", "2-bundesliga-germany"]);
const fixtureSchema = z.object({
  externalId: z.string().regex(/^\d+$/),
  homeTeam: z.string().min(1).max(128),
  awayTeam: z.string().min(1).max(128),
});
const priceSchema = z
  .string()
  .regex(/^\d{1,5}(?:\.\d{1,4})?$/)
  .refine((value) => Number(value) >= 1.01);
const shortDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

const marketDefinitions = {
  "Standard 1X2": { market: "1x2", line: "", selections: { "1": "home", X: "draw", "2": "away" } },
  "Both Teams to Score": { market: "btts", line: "", selections: { BTS: "yes", OTS: "no" } },
  "Double Chance": {
    market: "double_chance",
    line: "",
    selections: { "1X": "home_or_draw", "12": "home_or_away", X2: "away_or_draw" },
  },
} as const;

function marketDefinition(
  title: string,
): { market: Quote["market"]; line: string; selections: Record<string, string> } | undefined {
  if (Object.hasOwn(marketDefinitions, title))
    return marketDefinitions[title as keyof typeof marketDefinitions];
  const line = /^Over\/Under (\d+(?:\.\d+)?)$/.exec(title)?.[1];
  if (line) return { market: "totals", line, selections: { Ovr: "over", Und: "under" } };
}

const entityValues = new Map([
  ["&amp;", "&"],
  ["&nbsp;", " "],
  ["&apos;", "'"],
  ["&#39;", "'"],
  ["&quot;", '"'],
]);
const cellText = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:[a-z]+|#39);/g, (entity) => entityValues.get(entity) ?? entity)
    .trim();

function readQuotes(html: string): Quote[] {
  const quotes: Quote[] = [];
  for (const table of html.matchAll(/<table class="odds">([\s\S]*?)<\/table>/g)) {
    const body = table[1] ?? "";
    const headings = Array.from(body.matchAll(/<th(?:\s[^>]*)?>([\s\S]*?)<\/th>/g), (cell) =>
      cellText(cell[1] ?? ""),
    );
    const definition = marketDefinition(headings[0] ?? "");
    if (!definition) continue;
    const row = Array.from(body.matchAll(/<tr>([\s\S]*?)<\/tr>/g), (match) => match[1] ?? "").find(
      (match) => />Coefficient<\/span>/.test(match),
    );
    if (!row) throw new Error(`Missing coefficient row for ${headings[0]}`);
    const values = Array.from(row.matchAll(/<td class="odd\b[^>]*>([\s\S]*?)<\/td>/g), (cell) =>
      cellText(cell[1] ?? ""),
    );
    // Totals and BTTS put an empty cell between the coefficient label and the prices.
    if (values.length === headings.length && values[0] === "") values.shift();
    if (values.length !== headings.length - 1)
      throw new Error(`Invalid coefficient columns for ${headings[0]}`);
    for (const [index, raw] of values.entries()) {
      const selection = definition.selections[headings[index + 1] ?? ""];
      if (!selection) throw new Error(`Unknown selection for ${headings[0]}`);
      if (raw === "" || raw === "-") continue;
      quotes.push({
        market: definition.market,
        line: definition.line,
        selection,
        price: priceSchema.parse(raw),
      });
    }
  }
  return quotes;
}

function kickoffTime(date: string, localTime: string | undefined, zone: string): Date | null {
  if (!localTime || !/^\d{2}:\d{2}$/.test(localTime)) return null;
  const local = Date.parse(`${date}T${localTime}:00Z`);
  if (!Number.isFinite(local)) return null;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const candidates = [-1, 0, 1, 2]
    .map((offset) => new Date(local - offset * 3_600_000))
    .filter((value) => {
      const parts = Object.fromEntries(
        formatter.formatToParts(value).map(({ type, value: part }) => [type, part]),
      );
      return (
        `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}` ===
        `${date}T${localTime}`
      );
    });
  return candidates.length === 1 ? (candidates[0] ?? null) : null;
}

export function readCalendar(html: string, date: string) {
  const label = shortDate.format(new Date(`${date}T00:00:00Z`));
  if (!html.includes(`<title>Football Tips for ${label} | PrimaTips.com</title>`)) {
    throw new Error(`PrimaTips calendar date mismatch for ${date}`);
  }
  if (!html.includes('<div class="game-head">')) {
    throw new Error(`PrimaTips calendar structure missing for ${date}`);
  }
  const fixtureLinks = new Set(
    Array.from(
      html.matchAll(
        /href=["'](\/tip\/[^"' ]+-(?:premier-league-england|2-bundesliga-germany)-\d+)["']/g,
      ),
      (link) => link[1],
    ),
  );
  const fixtures = new Map<
    string,
    {
      sourceUrl: string;
      competition: keyof typeof competitions;
      externalId: string;
      score: FixtureObservation["score"];
    }
  >();
  for (const entry of html.matchAll(
    /<a id="g_(\d+)" href="(\/tip\/[a-z\d-]+)" class="game">([\s\S]*?)<\/a>/g,
  )) {
    const [, externalId, path, body] = entry;
    const competition = competitionSchema.safeParse(
      path?.match(/-(premier-league-england|2-bundesliga-germany)-\d+$/)?.[1],
    );
    if (!competition.success) continue;
    if (!externalId || !path?.endsWith(`-${externalId}`) || fixtures.has(externalId)) {
      throw new Error(`Invalid or duplicate fixture identifier on ${date}`);
    }
    const fullTime = body?.match(
      /class="res rsl">\s*<span class="r">(\d{1,2})<\/span>\s*<span class="sp">-<\/span>\s*<span class="r">(\d{1,2})/,
    );
    fixtureLinks.delete(path);
    fixtures.set(externalId, {
      externalId,
      sourceUrl: new URL(path, origin).href,
      competition: competition.data,
      score: fullTime ? { home: Number(fullTime[1]), away: Number(fullTime[2]) } : null,
    });
  }
  if (fixtureLinks.size > 0) throw new Error(`Unparsed PrimaTips fixtures on ${date}`);
  return [...fixtures.values()];
}

type CalendarFixture = ReturnType<typeof readCalendar>[number];

export function readFixture(
  html: string,
  date: string,
  fixture: CalendarFixture,
): FixtureObservation {
  const [year, month, day] = date.split("-");
  const league = competitions[fixture.competition];
  const title = html.match(/<h1 class="game-league">([^<]+)/)?.[1]?.trim();
  if (!html.includes(`, ${day}.${month}.${year}<br`) || title !== `${league.title} -`) {
    throw new Error(`PrimaTips fixture date or competition mismatch: ${fixture.externalId}`);
  }
  const names =
    /class="team-flag-left">[\s\S]*?<h1>([^<]+)<\/h1>[\s\S]*?class="team-flag-right">[\s\S]*?<h1>([^<]+)<\/h1>/.exec(
      html,
    );
  const localTime = html.match(/\((\d{2}:\d{2})&nbsp;local time\)/)?.[1];
  return {
    ...fixtureSchema.parse({
      externalId: fixture.externalId,
      homeTeam: cellText(names?.[1] ?? ""),
      awayTeam: cellText(names?.[2] ?? ""),
    }),
    sourceUrl: fixture.sourceUrl,
    competition: fixture.competition,
    fixtureDate: date,
    kickoffAt: kickoffTime(date, localTime, league.zone),
    score: fixture.score,
    quotes: readQuotes(html),
  };
}

export function createPrimaTipsProvider(fetchPage: typeof fetch = fetch): OddsProvider {
  let nextRequestAt = 0;
  async function get(url: string, signal: AbortSignal) {
    signal.throwIfAborted();
    while (nextRequestAt > Date.now()) {
      await delay(Math.min(60_000, nextRequestAt - Date.now()), undefined, { signal });
    }
    nextRequestAt = Date.now() + 1_000;
    const response = await fetchPage(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      redirect: "error",
    });
    if (response.status === 429 || response.status === 503) {
      const header = response.headers.get("retry-after") ?? "";
      const retryAt = /^\d+$/.test(header)
        ? Date.now() + Number(header) * 1_000
        : Date.parse(header);
      nextRequestAt = Math.max(Date.now() + 60_000, Number.isFinite(retryAt) ? retryAt : 0);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`PrimaTips HTTP ${response.status} for ${url}`);
    }
    return response.text();
  }
  return {
    name: "primatips",
    async *fixtures(date, signal) {
      const listing = await get(`${origin}/tips/${date}`, signal);
      for (const fixture of readCalendar(listing, date)) {
        yield readFixture(await get(fixture.sourceUrl, signal), date, fixture);
      }
    },
  };
}

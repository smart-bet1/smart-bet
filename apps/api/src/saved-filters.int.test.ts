import { randomUUID } from "node:crypto";
import {
  SAVED_FILTER_STATE_VERSION,
  type SavedFilter,
  savedFilterPageSchema,
  savedFilterSchema,
} from "@smart-bet/contracts";
import { ACCESS_EXPIRED, GRID_COLUMNS } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createAccessFixtures,
  createTestApp,
  NOW,
  SAVED_FILTER_LIMIT,
  WEB_ORIGIN,
} from "./test-access.ts";

const databaseUrl = loadConfigOrExit().databaseUrl;
const testApp = createTestApp({ databaseUrl });
const { db } = testApp;
const { call, createSignedIn } = await createAccessFixtures(testApp, "savedFilters", WEB_ORIGIN);

// Other suites share the database: the matches here are this run's own championship.
const championshipId = randomUUID();
const [teamA, teamB] = [randomUUID(), randomUUID()];
const fixtureIds: string[] = [];

const at = (iso: string, minutes: number) => new Date(Date.parse(iso) + minutes * 60_000);

/** A fixture with a home price, and its result received two hours after kickoff. */
async function fixture(kickoff: string, home: string, score: [number, number]) {
  const id = randomUUID();
  fixtureIds.push(id);
  await db.fixture.create({
    data: {
      id,
      championshipId,
      homeTeamId: teamA,
      awayTeamId: teamB,
      kickoffAt: new Date(kickoff),
    },
  });
  await db.oddsPrice.create({
    data: {
      fixtureId: id,
      ...GRID_COLUMNS.home,
      price: home,
      source: "odds_history",
      sourceRecord: `test:${randomUUID()}`,
      receivedAt: at(kickoff, -600),
    },
  });
  await db.fixtureResult.create({
    data: {
      fixtureId: id,
      homeGoals: score[0],
      awayGoals: score[1],
      source: "odds_history",
      sourceRecord: `test:${randomUUID()}`,
      receivedAt: at(kickoff, 120),
    },
  });
}

beforeAll(async () => {
  await db.championship.create({ data: { id: championshipId, name: "Saved Filters League" } });
  await db.team.createMany({
    data: [
      { id: teamA, name: "Saved A" },
      { id: teamB, name: "Saved B" },
    ],
  });
  await fixture("2025-04-01T18:00:00.000Z", "2.1000", [2, 0]);
  await fixture("2025-04-02T18:00:00.000Z", "2.1005", [0, 1]);
  await fixture("2025-04-03T18:00:00.000Z", "2.1999", [1, 1]);
  // Outside the odds window of 2,1: 2.1 up to 2.2, excluded.
  await fixture("2025-04-04T18:00:00.000Z", "2.5000", [3, 0]);
  // Its result arrives only after the asOf the replay reads at.
  await fixture("2025-04-05T18:00:00.000Z", "2.1000", [0, 0]);
});

afterAll(async () => {
  await db.oddsPrice.deleteMany({ where: { fixtureId: { in: fixtureIds } } });
  await db.fixtureResult.deleteMany({ where: { fixtureId: { in: fixtureIds } } });
  await db.fixture.deleteMany({ where: { id: { in: fixtureIds } } });
  await db.championship.delete({ where: { id: championshipId } });
  await db.team.deleteMany({ where: { id: { in: [teamA, teamB] } } });
  await db.$disconnect();
});

const corridor = (filters: Record<string, string>) => ({
  version: SAVED_FILTER_STATE_VERSION,
  filters,
});

/** The query of the grid and its summary that a saved filter's state stands for. */
const queryOf = (state: SavedFilter["state"]): Record<string, string> =>
  Object.fromEntries(
    Object.entries(state.filters).filter((entry): entry is [string, string] => !!entry[1]),
  );

const save = (cookie: string, body: unknown) => call("/api/saved-filters", { cookie, body });

async function saved(cookie: string, name: string, filters: Record<string, string> = {}) {
  const res = await save(cookie, { name, mode: "corridor", state: corridor(filters) });
  expect(res.status).toBe(201);
  return savedFilterSchema.parse(await res.json());
}

async function list(cookie: string, query = ""): Promise<SavedFilter[]> {
  const res = await call(`/api/saved-filters${query}`, { cookie, method: "GET" });
  expect(res.status).toBe(200);
  return savedFilterPageSchema.parse(await res.json()).filters;
}

describe("a saved filter", () => {
  it("replays to the same grid and summary for the same asOf", async () => {
    const user = await createSignedIn("user");
    const filters = {
      championshipId,
      home: "2,1",
      from: "2025-04-01",
      to: "2025-04-06T00:00:00+03:00",
    };
    await saved(user.cookie, "Дома около 2.1", filters);
    const [stored] = await list(user.cookie);
    if (!stored) throw new Error("the saved filter is not listed");
    // The kickoff range comes back as UTC instants; the rest as sent.
    expect(stored.state).toEqual(
      corridor({
        ...filters,
        from: "2025-04-01T00:00:00.000Z",
        to: "2025-04-05T21:00:00.000Z",
      }),
    );

    // After the fifth kickoff, before its result.
    const asOf = "2025-04-05T19:00:00.000Z";
    const read = async (path: string, query: Record<string, string>) => {
      const res = await call(`${path}?${new URLSearchParams({ ...query, asOf })}`, {
        cookie: user.cookie,
        method: "GET",
      });
      expect(res.status).toBe(200);
      return res.json();
    };
    const replayed = queryOf(stored.state);
    for (const path of ["/api/matches", "/api/matches/summary"])
      expect(await read(path, replayed)).toEqual(await read(path, filters));
    // The filters selected something: three matches in the window, settled by asOf.
    const summary = (await read("/api/matches/summary", replayed)) as { matchCount: number };
    expect(summary.matchCount).toBe(3);
  });

  it("keeps a rolling period by its name, alongside a state with a kickoff range", async () => {
    const user = await createSignedIn("user");
    await saved(user.cookie, "Диапазон", { championshipId, from: "2025-04-01" });
    await saved(user.cookie, "Последние 30 дней", { championshipId, period: "30d" });
    const states = (await list(user.cookie)).map((filter) => filter.state);
    expect(states).toEqual(
      expect.arrayContaining([
        corridor({ championshipId, period: "30d" }),
        corridor({ championshipId, from: "2025-04-01T00:00:00.000Z" }),
      ]),
    );
  });

  it("is listed newest first, by pages", async () => {
    const user = await createSignedIn("user");
    const first = await saved(user.cookie, "Первый");
    const second = await saved(user.cookie, "Второй");
    // Saved within one millisecond, the two would be ordered by ID: set their moments apart.
    await db.savedFilter.update({
      where: { id: first.id },
      data: { createdAt: new Date("2026-12-01T10:00:00.000Z") },
    });
    await db.savedFilter.update({
      where: { id: second.id },
      data: { createdAt: new Date("2026-12-01T11:00:00.000Z") },
    });

    const res = await call("/api/saved-filters?limit=1", { cookie: user.cookie, method: "GET" });
    const page = savedFilterPageSchema.parse(await res.json());
    expect(page.filters.map((f) => f.id)).toEqual([second.id]);
    expect(page.nextCursor).not.toBeNull();
    const rest = await list(user.cookie, `?limit=1&cursor=${page.nextCursor}`);
    expect(rest.map((f) => f.id)).toEqual([first.id]);
  });

  it("is renamed and deleted by its owner", async () => {
    const user = await createSignedIn("user");
    const filter = await saved(user.cookie, "Старое имя");

    const renamed = await call(`/api/saved-filters/${filter.id}`, {
      cookie: user.cookie,
      method: "PATCH",
      body: { name: "  Новое имя  " },
    });
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toMatchObject({ id: filter.id, name: "Новое имя" });

    const deleted = await call(`/api/saved-filters/${filter.id}`, {
      cookie: user.cookie,
      method: "DELETE",
    });
    expect(deleted.status).toBe(204);
    expect(await list(user.cookie)).toEqual([]);
  });
});

describe("isolation between users", () => {
  it("lists only the user's own filters, and answers 404 for another user's", async () => {
    const owner = await createSignedIn("user");
    const other = await createSignedIn("user");
    const filter = await saved(owner.cookie, "Чужой");

    expect(await list(other.cookie)).toEqual([]);
    for (const [method, body] of [
      ["PATCH", { name: "Мой" }],
      ["DELETE", undefined],
    ] as const) {
      const res = await call(`/api/saved-filters/${filter.id}`, {
        cookie: other.cookie,
        method,
        body,
      });
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ code: "SAVED_FILTER_NOT_FOUND" });
    }
    // Untouched for its owner.
    expect((await list(owner.cookie)).map((f) => f.name)).toEqual(["Чужой"]);
  });

  it("answers 404 for an ID no filter has", async () => {
    const user = await createSignedIn("user");
    const res = await call(`/api/saved-filters/${randomUUID()}`, {
      cookie: user.cookie,
      method: "DELETE",
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /api/saved-filters refusals", () => {
  it("answers 400 for a filter state version it does not read", async () => {
    const user = await createSignedIn("user");
    const res = await save(user.cookie, {
      name: "Из будущего",
      mode: "corridor",
      state: { version: 2, filters: {} },
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string; details: Record<string, string[]> };
    expect(body.code).toBe("BAD_REQUEST");
    expect(body.details.state).toContain("unsupported filter state version; expected 1");
    expect(await list(user.cookie)).toEqual([]);
  });

  it.each([
    ["an odds value", { home: "1" }],
    ["a side without a team", { side: "home" }],
    ["paging", { cursor: "x" }],
    ["an asOf", { asOf: "2025-04-10T00:00:00.000Z" }],
    ["the chart", { chart: "home" }],
    ["a period it does not know", { period: "1y" }],
    ["a period with a kickoff range", { period: "7d", from: "2025-04-01" }],
  ])("answers 400 for %s in the filters", async (_, filters) => {
    const user = await createSignedIn("user");
    const res = await save(user.cookie, { name: "x", mode: "corridor", state: corridor(filters) });
    expect(res.status).toBe(400);
  });

  it.each([
    ["no name", { name: "   ", mode: "corridor" }],
    ["a long name", { name: "x".repeat(101), mode: "corridor" }],
    ["another mode", { name: "x", mode: "twins" }],
  ])("answers 400 for %s", async (_, fields) => {
    const user = await createSignedIn("user");
    const res = await save(user.cookie, { ...fields, state: corridor({}) });
    expect(res.status).toBe(400);
  });

  it(`answers 409 SAVED_FILTER_LIMIT past ${SAVED_FILTER_LIMIT} filters`, async () => {
    const user = await createSignedIn("user");
    for (let n = 1; n <= SAVED_FILTER_LIMIT; n++) await saved(user.cookie, `Фильтр ${n}`);

    const res = await save(user.cookie, { name: "Лишний", mode: "corridor", state: corridor({}) });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: "SAVED_FILTER_LIMIT",
      details: { limit: SAVED_FILTER_LIMIT },
    });
    expect(await list(user.cookie)).toHaveLength(SAVED_FILTER_LIMIT);
  });

  it("keeps the limit when saves arrive at once", async () => {
    const user = await createSignedIn("user");
    const answers = await Promise.all(
      Array.from({ length: SAVED_FILTER_LIMIT + 3 }, (_, n) =>
        save(user.cookie, { name: `Сразу ${n}`, mode: "corridor", state: corridor({}) }),
      ),
    );
    const statuses = answers.map((res) => res.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(SAVED_FILTER_LIMIT);
    expect(statuses.filter((status) => status === 409)).toHaveLength(3);
  });

  it("answers 403 to a write from another origin", async () => {
    const user = await createSignedIn("user");
    const res = await call("/api/saved-filters", {
      cookie: user.cookie,
      origin: "https://evil.example",
      body: { name: "x", mode: "corridor", state: corridor({}) },
    });
    expect(res.status).toBe(403);
  });
});

describe("guards", () => {
  it("answers 401 without a session", async () => {
    const res = await call("/api/saved-filters", { method: "GET" });
    expect(res.status).toBe(401);
  });

  it("answers 403 ACCESS_EXPIRED once the user's access has ended", async () => {
    const expired = await createSignedIn("user");
    // The test app's clock is fixed at NOW: access ending then has ended.
    await db.user.update({ where: { id: expired.id }, data: { accessUntil: NOW } });

    const res = await call("/api/saved-filters", { cookie: expired.cookie, method: "GET" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(ACCESS_EXPIRED);
  });

  describe.each([
    ["matchGrid", { matchGridOn: false }],
    ["savedFilters", { savedFiltersOn: false }],
  ])("while the %s flag is off", (_, flags) => {
    const off = createTestApp({ databaseUrl, ...flags });
    afterAll(() => off.db.$disconnect());

    it("answers 404, even to a signed-in user", async () => {
      const user = await createSignedIn("user");
      const res = await off.app.request("/api/saved-filters", {
        headers: { cookie: user.cookie },
      });
      expect(res.status).toBe(404);
    });
  });
});

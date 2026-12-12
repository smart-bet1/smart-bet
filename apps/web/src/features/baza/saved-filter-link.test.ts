import { isOddsFilterValue, savedFilterStateSchema } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import { BAZA_LINK_KEYS, bazaLinkOf } from "../../lib/baza-link.ts";
import {
  apiQueryOf,
  type BazaSearch,
  bazaSearchFrom,
  savedFilterStateOf,
  withPeriod,
} from "./view.ts";

// A saved filter opened from "Мои фильтры" (lib/baza-link.ts) must ask the API for the very
// matches it was saved with: the link is read back here as База's page reads its URL. The search
// holds every key База's URL has, so a filter added to База but not to the link fails here.

/** What the page keeps in its URL but a saved filter does not: the page, the moment, the chart. */
const PAGE_ONLY = ["cursor", "before", "asOf", "chart"];

/**
 * Every key bazaSearchFrom reads from the URL, found by watching it read. Every key read on this
 * empty URL is found; a key read only when another one has some value would be missed.
 */
function urlKeys(): string[] {
  const read: string[] = [];
  const watched = new Proxy(
    {},
    {
      get: (_, key) => {
        if (typeof key === "string") read.push(key);
        return undefined;
      },
    },
  );
  bazaSearchFrom(watched);
  return [...new Set(read)];
}

const VALUES: Record<string, string> = {
  championshipId: "e2e0b0a0-0000-4000-8000-000000000001",
  teamId: "e2e0b0a0-0000-4000-8000-000000000011",
  side: "away",
  from: "2025-03-01",
  to: "2025-03-10",
};

/**
 * A valid value for each filter key: odds for a grid column. The kickoff range, not the period
 * that would take its place (withPeriod).
 */
function fullSearch(): BazaSearch {
  const search: Record<string, string> = {};
  urlKeys()
    .filter((key) => !PAGE_ONLY.includes(key) && key !== "period")
    .forEach((key, index) => {
      // Distinct odds per column, "2,1" typed with a comma as users do.
      search[key] = VALUES[key] ?? (index % 2 === 0 ? `2,${index}` : `1.${index + 1}`);
    });
  return search as BazaSearch;
}

const reopened = (search: BazaSearch, savedIn: string, openedIn: string) => {
  const { filters } = savedFilterStateSchema.parse(savedFilterStateOf(search, savedIn));
  const link = new URL(bazaLinkOf(filters, openedIn), "http://web.test");
  return { filters, search: bazaSearchFrom(Object.fromEntries(link.searchParams)) };
};

describe("a saved filter opened in База", () => {
  it("carries every filter База's URL has", () => {
    const filters = urlKeys().filter((key) => !PAGE_ONLY.includes(key));
    expect([...BAZA_LINK_KEYS].sort()).toEqual([...filters].sort());
  });

  it("is checked with valid odds in every column", () => {
    const search = fullSearch();
    for (const [key, value] of Object.entries(search))
      if (!(key in VALUES)) expect(isOddsFilterValue(value.replace(",", "."))).toBe(true);
  });

  it.each(["Europe/Moscow", "UTC", "America/New_York"])(
    "shows the search it was saved from, every filter set, in %s",
    (timeZone) => {
      const search = fullSearch();
      expect(reopened(search, timeZone, timeZone).search).toEqual(search);
    },
  );

  it.each(["Europe/Moscow", "UTC", "America/New_York"])(
    "shows the search it was saved from with a period in place of the range, in %s",
    (timeZone) => {
      const search = withPeriod(fullSearch(), "30d");
      expect(reopened(search, timeZone, timeZone).search).toEqual(search);
    },
  );

  it("asks the API for the saved kickoff range when opened in another zone", () => {
    const { filters, search: opened } = reopened(fullSearch(), "Europe/Moscow", "UTC");
    const query = apiQueryOf(opened, "UTC");
    expect(new Date(query.from ?? "").toISOString()).toBe(filters.from);
    expect(new Date(query.to ?? "").toISOString()).toBe(filters.to);
  });
});

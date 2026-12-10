import { savedFilterStateSchema } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import { bazaLinkOf } from "../../lib/baza-link.ts";
import { apiQueryOf, bazaSearchFrom, savedFilterStateOf } from "./view.ts";

// A saved filter opened from "Мои фильтры" (lib/baza-link.ts) must ask the API for the very
// matches it was saved with: the link is read back here as База's page reads its URL.

const search = {
  championshipId: "e2e0b0a0-0000-4000-8000-000000000001",
  teamId: "e2e0b0a0-0000-4000-8000-000000000011",
  side: "away",
  from: "2025-03-01",
  to: "2025-03-10",
  home: "2,1",
  over2_5: "1.9",
};

const reopened = (savedIn: string, openedIn: string) => {
  const { filters } = savedFilterStateSchema.parse(savedFilterStateOf(search, savedIn));
  const link = new URL(bazaLinkOf(filters, openedIn), "http://web.test");
  return { filters, search: bazaSearchFrom(Object.fromEntries(link.searchParams)) };
};

describe("a saved filter opened in База", () => {
  it.each(["Europe/Moscow", "UTC", "America/New_York"])(
    "shows the search it was saved from, in %s",
    (timeZone) => {
      expect(reopened(timeZone, timeZone).search).toEqual(search);
    },
  );

  it("asks the API for the saved kickoff range when opened in another zone", () => {
    const { filters, search: opened } = reopened("Europe/Moscow", "UTC");
    const query = apiQueryOf(opened, "UTC");
    expect(new Date(query.from ?? "").toISOString()).toBe(filters.from);
    expect(new Date(query.to ?? "").toISOString()).toBe(filters.to);
  });
});

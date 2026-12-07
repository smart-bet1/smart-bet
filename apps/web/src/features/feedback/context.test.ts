import { feedbackDraftSchema } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import { feedbackContext, filtersFromSearch } from "./context.ts";

const NOW = new Date("2026-12-07T12:00:00.000Z");

describe("filtersFromSearch", () => {
  it("keeps one value as a string and repeated ones as a list", () => {
    expect(filtersFromSearch("?sport=football&league=epl&league=laliga&q=a%20b")).toEqual({
      sport: "football",
      league: ["epl", "laliga"],
      q: "a b",
    });
  });

  it("is empty without a query", () => {
    expect(filtersFromSearch("")).toEqual({});
  });
});

describe("feedbackContext", () => {
  const page = { pathname: "/matches", search: "?sport=football", dark: true, now: NOW };

  it("takes the filters from the query when the page reported none", () => {
    expect(feedbackContext({ ...page, filters: null })).toEqual({
      url: "/matches?sport=football",
      filters: { sport: "football" },
      theme: "dark",
      clientTime: "2026-12-07T12:00:00.000Z",
    });
  });

  it("prefers the filter state the page reported", () => {
    const filters = { odds: { min: "1.50", max: "2.10" } };
    expect(feedbackContext({ ...page, dark: false, filters })).toMatchObject({
      filters,
      theme: "light",
    });
  });

  it("is accepted by the shared schema, which drops a token from the URL and filters", () => {
    const context = feedbackContext({
      pathname: "/reset-password",
      search: "?token=abc&lang=ru",
      dark: false,
      filters: null,
      now: NOW,
    });
    const parsed = feedbackDraftSchema.parse({ text: "x", category: null, context });
    expect(parsed.context.url).toBe("/reset-password?lang=ru");
    expect(parsed.context.filters).toEqual({ lang: "ru" });
  });
});

import { describe, expect, it } from "vitest";
import { chooseRecord, chooseShownPrices, chooseShownResults } from "./record-choice.ts";

type Price = {
  id: string;
  fixtureId: string;
  market: string;
  line: string;
  outcome: string;
  source: string;
  availableAt: Date;
  receivedAt: Date;
};

const at = (time: string) => new Date(`2026-05-01T${time}:00Z`);

const price = (id: string, overrides: Partial<Price> = {}): Price => ({
  id,
  fixtureId: "f1",
  market: "1x2",
  line: "",
  outcome: "home",
  source: "primatips",
  availableAt: at("18:00"),
  receivedAt: at("18:00"),
  ...overrides,
});

describe("chooseRecord", () => {
  it("picks the latest availableAt, whatever the source and receipt time", () => {
    const chosen = chooseRecord([
      price("early", { availableAt: at("12:00"), receivedAt: at("12:00") }),
      price("late", { availableAt: at("16:00"), receivedAt: at("16:00"), source: "odds_history" }),
      price("archived", { availableAt: at("15:00"), receivedAt: at("23:00") }),
    ]);

    expect(chosen?.id).toBe("late");
  });

  it("on a tie of availableAt, picks PrimaTips over Odds History, even received earlier", () => {
    const chosen = chooseRecord([
      price("oh", { source: "odds_history", receivedAt: at("23:00") }),
      price("pt", { source: "primatips", receivedAt: at("20:00") }),
    ]);

    expect(chosen?.id).toBe("pt");
  });

  it("ranks AsianOddsPortal after Odds History when both prices are available at the same time", () => {
    const portal = price("portal", { source: "asian_odds_portal", receivedAt: at("23:00") });
    const archive = price("archive", { source: "odds_history", receivedAt: at("21:00") });
    expect(chooseRecord([portal, archive])?.id).toBe("archive");
    expect(chooseRecord([portal])?.id).toBe("portal");
  });

  it("uses the local archive as a fallback and prefers closing quotes on a tie", () => {
    const portal = price("portal", { source: "asian_odds_portal" });
    const closing = price("closing", { source: "football_charts" });
    const observed = price("observed", { source: "vigarchive", receivedAt: at("23:00") });

    expect(chooseRecord([observed, closing, portal])?.id).toBe("portal");
    expect(chooseRecord([observed, closing])?.id).toBe("closing");
    expect(chooseRecord([observed])?.id).toBe("observed");
  });

  it("on a tie of availableAt and source, picks the latest receivedAt", () => {
    const chosen = chooseRecord([
      price("first", { receivedAt: at("20:00") }),
      price("second", { receivedAt: at("22:00") }),
      price("third", { receivedAt: at("21:00") }),
    ]);

    expect(chosen?.id).toBe("second");
  });

  it("keeps the first given on a full tie", () => {
    expect(chooseRecord([price("a"), price("b")])?.id).toBe("a");
  });

  it("returns undefined for no prices", () => {
    expect(chooseRecord([])).toBeUndefined();
  });

  it("refuses a source that SOURCE_ORDER does not rank", () => {
    expect(() => chooseRecord([price("a"), price("b", { source: "unknown" })])).toThrow(/unknown/);
  });

  it("refuses an unranked source even when no tie needs it", () => {
    expect(() => chooseRecord([price("only", { source: "unknown" })])).toThrow(/unknown/);
    expect(() =>
      chooseRecord([price("a", { availableAt: at("12:00") }), price("b", { source: "unknown" })]),
    ).toThrow(/unknown/);
  });
});

describe("chooseShownPrices", () => {
  it("chooses separately for each fixture, market, line and outcome", () => {
    const shown = chooseShownPrices([
      price("home-old", { availableAt: at("12:00") }),
      price("home-new", { availableAt: at("13:00") }),
      price("away", { outcome: "away" }),
      price("over-2.5", { market: "totals", line: "2.5", outcome: "over" }),
      price("over-3.5", { market: "totals", line: "3.5", outcome: "over" }),
      price("other-fixture", { fixtureId: "f2", availableAt: at("11:00") }),
    ]);

    expect(shown.map((p) => p.id)).toEqual([
      "home-new",
      "away",
      "over-2.5",
      "over-3.5",
      "other-fixture",
    ]);
  });
});

type Result = Pick<Price, "id" | "fixtureId" | "source" | "availableAt" | "receivedAt">;

const result = (id: string, overrides: Partial<Result> = {}): Result => ({
  id,
  fixtureId: "f1",
  source: "primatips",
  availableAt: at("20:00"),
  receivedAt: at("20:00"),
  ...overrides,
});

describe("chooseShownResults", () => {
  it("chooses one result per fixture: a later correction replaces the earlier result", () => {
    const shown = chooseShownResults([
      result("f1-first"),
      result("f1-correction", { availableAt: at("21:00"), receivedAt: at("23:00") }),
      result("f2-oh", { fixtureId: "f2", source: "odds_history", availableAt: at("21:00") }),
      result("f2-pt", { fixtureId: "f2", source: "primatips", availableAt: at("21:00") }),
    ]);

    expect(shown.map((r) => r.id)).toEqual(["f1-correction", "f2-pt"]);
  });
});

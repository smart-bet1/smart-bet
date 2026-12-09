import { describe, expect, it } from "vitest";
import { choosePrice, chooseShownPrices } from "./price-choice.ts";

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

describe("choosePrice", () => {
  it("picks the latest availableAt, whatever the source and receipt time", () => {
    const chosen = choosePrice([
      price("early", { availableAt: at("12:00"), receivedAt: at("12:00") }),
      price("late", { availableAt: at("16:00"), receivedAt: at("16:00"), source: "odds_history" }),
      price("archived", { availableAt: at("15:00"), receivedAt: at("23:00") }),
    ]);

    expect(chosen?.id).toBe("late");
  });

  it("on a tie of availableAt, picks PrimaTips over Odds History, even received earlier", () => {
    const chosen = choosePrice([
      price("oh", { source: "odds_history", receivedAt: at("23:00") }),
      price("pt", { source: "primatips", receivedAt: at("20:00") }),
    ]);

    expect(chosen?.id).toBe("pt");
  });

  it("on a tie of availableAt and source, picks the latest receivedAt", () => {
    const chosen = choosePrice([
      price("first", { receivedAt: at("20:00") }),
      price("second", { receivedAt: at("22:00") }),
      price("third", { receivedAt: at("21:00") }),
    ]);

    expect(chosen?.id).toBe("second");
  });

  it("keeps the first given on a full tie", () => {
    expect(choosePrice([price("a"), price("b")])?.id).toBe("a");
  });

  it("returns undefined for no prices", () => {
    expect(choosePrice([])).toBeUndefined();
  });

  it("refuses a source that SOURCE_ORDER does not rank", () => {
    expect(() => choosePrice([price("a"), price("b", { source: "unknown" })])).toThrow(/unknown/);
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

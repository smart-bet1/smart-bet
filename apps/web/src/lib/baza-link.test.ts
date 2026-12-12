import { describe, expect, it } from "vitest";
import { bazaLinkOf, kickoffBoundOf } from "./baza-link.ts";

describe("a stored kickoff bound in База's URL", () => {
  it.each([
    // Moscow midnight of 1 March: that day, or the last day before it.
    ["2025-02-28T21:00:00.000Z", "from", "Europe/Moscow", "2025-03-01"],
    ["2025-02-28T21:00:00.000Z", "to", "Europe/Moscow", "2025-02-28"],
    ["2025-03-01T00:00:00.000Z", "from", "UTC", "2025-03-01"],
    ["2025-03-11T00:00:00.000Z", "to", "UTC", "2025-03-10"],
    // New York's day after spring forward starts at 04:00 UTC, the day before at 05:00.
    ["2025-03-10T04:00:00.000Z", "to", "America/New_York", "2025-03-09"],
  ] as const)("%s as %s in %s is %s", (instant, bound, timeZone, day) => {
    expect(kickoffBoundOf(instant, bound, timeZone)).toBe(day);
  });

  it("stays the instant when it is no start of a day in the zone, so it selects the same matches", () => {
    // Saved in Moscow, read in UTC.
    expect(kickoffBoundOf("2025-02-28T21:00:00.000Z", "from", "UTC")).toBe(
      "2025-02-28T21:00:00.000Z",
    );
    expect(kickoffBoundOf("not a moment", "to", "UTC")).toBe("not a moment");
  });
});

describe("the База link of saved filters", () => {
  it("is База itself for a filter of every match", () => {
    expect(bazaLinkOf({}, "UTC")).toBe("/baza");
  });

  it("names the filters as База's URL does, its days in the user's zone", () => {
    const href = bazaLinkOf(
      {
        draw: "3.4",
        home: "2,1",
        to: "2025-03-31T21:00:00.000Z",
        from: "2025-02-28T21:00:00.000Z",
        side: "home",
        teamId: "e2e0b0a0-0000-4000-8000-000000000011",
        championshipId: "e2e0b0a0-0000-4000-8000-000000000001",
      },
      "Europe/Moscow",
    );
    expect(href).toBe(
      "/baza?championshipId=e2e0b0a0-0000-4000-8000-000000000001" +
        "&teamId=e2e0b0a0-0000-4000-8000-000000000011&side=home" +
        "&from=2025-03-01&to=2025-03-31&home=2%2C1&draw=3.4",
    );
  });

  it("carries a rolling period as its name, for База to resolve on the day it opens", () => {
    expect(bazaLinkOf({ period: "30d", home: "2.1" }, "Europe/Moscow")).toBe(
      "/baza?period=30d&home=2.1",
    );
  });
});

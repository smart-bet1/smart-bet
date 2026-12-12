import { matchGridCursor } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import { periodDays, periodToday } from "./period.ts";

describe("the days a period covers", () => {
  it.each([
    // N days ending today, today included.
    ["7d", "2026-12-12", "2026-12-06"],
    ["30d", "2026-12-12", "2026-11-13"],
    ["7d", "2026-01-03", "2025-12-28"],
    // A leap year's 29 February is one of the days.
    ["7d", "2028-03-01", "2028-02-24"],
    ["30d", "2028-03-01", "2028-02-01"],
    // The same day 3 months ago.
    ["3m", "2026-12-12", "2026-09-12"],
    ["3m", "2026-02-15", "2025-11-15"],
    // A day the earlier month lacks is that month's last.
    ["3m", "2026-05-31", "2026-02-28"],
    ["3m", "2028-05-31", "2028-02-29"],
    ["3m", "2026-12-31", "2026-09-30"],
    // From 1 January: on 1 January itself, just that day.
    ["ytd", "2026-12-12", "2026-01-01"],
    ["ytd", "2026-01-01", "2026-01-01"],
    ["ytd", "2028-12-31", "2028-01-01"],
  ] as const)("%s through %s starts on %s", (period, today, from) => {
    expect(periodDays(period, today)).toEqual({ from, to: today });
  });

  it("is none for a day that is no date", () => {
    expect(periodDays("7d", "2026-02-30")).toBeNull();
  });
});

describe("the day a period ends on", () => {
  // 22:30 UTC on 31 December is already 1 January in Moscow, still 31 December in New York.
  const now = Date.parse("2026-12-31T22:30:00.000Z");

  it.each([
    ["UTC", "2026-12-31"],
    ["Europe/Moscow", "2027-01-01"],
    ["America/New_York", "2026-12-31"],
  ])("is today in the user's zone: %s, %s", (timeZone, day) => {
    expect(periodToday({}, timeZone, now)).toBe(day);
  });

  it("is the day of the moment the URL pins, on any day the link is opened", () => {
    const asOf = "2025-03-12T22:00:00.000Z";
    expect(periodToday({ asOf }, "UTC", now)).toBe("2025-03-12");
    expect(periodToday({ asOf }, "Europe/Moscow", now)).toBe("2025-03-13");
    // A date is the start of that day in UTC, as the API reads it.
    expect(periodToday({ asOf: "2025-03-12" }, "America/New_York", now)).toBe("2025-03-11");
  });

  it("is the day of the moment a later page's cursor carries", () => {
    const row = {
      kickoffAt: "2025-03-01T18:00:00.000Z",
      id: "e2e0b0a0-0000-4000-8000-000000000001",
    };
    const cursor = matchGridCursor("2025-03-12T12:00:00.000Z", row);
    expect(periodToday({ cursor }, "UTC", now)).toBe("2025-03-12");
    expect(periodToday({ before: cursor }, "UTC", now)).toBe("2025-03-12");
  });

  it("is today when the moment cannot be read: the API refuses it anyway", () => {
    expect(periodToday({ asOf: "yesterday", cursor: "x" }, "UTC", now)).toBe("2026-12-31");
  });
});

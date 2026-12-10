import { describe, expect, it } from "vitest";
import { startOfDay, validTimeZone } from "./time-zone.ts";

describe("the start of a calendar day in a zone", () => {
  it.each([
    ["UTC", "2025-03-11", "2025-03-11T00:00:00.000Z"],
    ["Europe/Moscow", "2025-03-11", "2025-03-10T21:00:00.000Z"],
    ["Asia/Tokyo", "2025-03-11", "2025-03-10T15:00:00.000Z"],
    ["America/New_York", "2025-03-08", "2025-03-08T05:00:00.000Z"],
    // Spring forward at 02:00 on 9 March: the day starts at midnight EST, the next one in EDT.
    ["America/New_York", "2025-03-09", "2025-03-09T05:00:00.000Z"],
    ["America/New_York", "2025-03-10", "2025-03-10T04:00:00.000Z"],
    // Fall back at 02:00 on 2 November: midnight is still EDT, the next day's is EST.
    ["America/New_York", "2025-11-02", "2025-11-02T04:00:00.000Z"],
    ["America/New_York", "2025-11-03", "2025-11-03T05:00:00.000Z"],
    // Clocks jumped from 00:00 to 01:00 on 7 September 2025: the day starts at the jump.
    ["America/Santiago", "2025-09-07", "2025-09-07T04:00:00.000Z"],
    ["Europe/Moscow", "2024-02-29", "2024-02-28T21:00:00.000Z"],
    ["Asia/Tokyo", "2026-01-01", "2025-12-31T15:00:00.000Z"],
  ])("in %s, %s starts at %s", (timeZone, date, instant) => {
    expect(startOfDay(date, timeZone)).toBe(instant);
  });

  it.each(["2025-02-30", "2025-13-01", "31.03.2025", "2025-3-1", ""])("refuses %j", (date) => {
    expect(startOfDay(date, "Europe/Moscow")).toBeNull();
  });
});

describe("a time zone from the cookie", () => {
  it.each([
    ["europe/moscow", "Europe/Moscow"],
    ["utc", "UTC"],
    // ICU's canonical name for a link; both have the same rules.
    ["America/Argentina/Buenos_Aires", "America/Buenos_Aires"],
  ])("gives %s its canonical name, %s", (zone, canonical) => {
    expect(validTimeZone(zone)).toBe(canonical);
  });

  it.each(["Europe/Moscow", "America/North_Dakota/New_Salem", "UTC", "Etc/GMT+3", "Asia/Tokyo"])(
    "accepts %s",
    (zone) => {
      expect(validTimeZone(zone)).toBe(zone);
    },
  );

  it.each([
    undefined,
    "",
    "Mars/Olympus",
    "Europe/Moscow; path=/",
    "../../etc/passwd",
    "<script>",
    `Europe/${"x".repeat(80)}`,
  ])("refuses %j", (zone) => {
    expect(validTimeZone(zone)).toBeNull();
  });
});

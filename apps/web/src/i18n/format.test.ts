import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatOdds, formatProfit } from "./format.ts";

describe("formatOdds", () => {
  it.each([
    ["2.1", "2.10"],
    ["1.8500", "1.85"],
    ["3.125", "3.125"],
  ])("shows %s as %s", (input, expected) => {
    expect(formatOdds(input)).toBe(expected);
  });

  it("throws on invalid input", () => {
    expect(() => formatOdds("1,85")).toThrow();
  });
});

describe("formatProfit", () => {
  it.each([
    ["2.4", "+2.40"],
    ["-1", "-1.00"],
    ["0", "0.00"],
  ])("shows %s as %s", (input, expected) => {
    expect(formatProfit(input)).toBe(expected);
  });

  it("throws on invalid input", () => {
    expect(() => formatProfit("abc")).toThrow();
  });
});

describe("formatDateTime", () => {
  const instant = "2026-12-07T21:30:00Z";

  it("formats a UTC instant in the given zone", () => {
    expect(formatDateTime(instant, { locale: "ru", timeZone: "UTC" })).toBe("07.12.2026, 21:30");
    expect(formatDateTime(instant, { locale: "ru", timeZone: "Europe/Moscow" })).toBe(
      "08.12.2026, 00:30",
    );
  });

  it("accepts an explicit offset", () => {
    expect(formatDateTime("2026-12-08T00:30:00+03:00", { locale: "ru", timeZone: "UTC" })).toBe(
      "07.12.2026, 21:30",
    );
  });

  it.each(["2026-12-07T21:30:00", "2026-12-07", "07.12.2026", "2026-13-40T00:00:00Z", ""])(
    "rejects %j, which is not an instant",
    (input) => {
      expect(() => formatDateTime(input, { locale: "ru", timeZone: "UTC" })).toThrow(TypeError);
    },
  );

  it("rejects an unknown time zone", () => {
    expect(() => formatDateTime(instant, { locale: "ru", timeZone: "Mars/Olympus" })).toThrow();
  });
});

describe("formatDate", () => {
  it("uses the calendar day of the given zone", () => {
    const instant = "2026-12-07T21:30:00Z";
    expect(formatDate(instant, { locale: "ru", timeZone: "UTC" })).toBe("07.12.2026");
    expect(formatDate(instant, { locale: "ru", timeZone: "Asia/Vladivostok" })).toBe("08.12.2026");
  });
});

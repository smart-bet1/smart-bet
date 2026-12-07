import { createFormatter } from "next-intl";
import { describe, expect, it } from "vitest";
import {
  formatDate,
  formatDateTime,
  formatDateTimeWithZone,
  formatOdds,
  formatProfit,
  formatRate,
  formatSignedProfit,
  formatSignedRoi,
} from "./format.ts";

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

// The separator sample sizes get from ICU plurals in ru ("1 234 ставки").
const GROUP = createFormatter({ locale: "ru" }).number(1234).charAt(1);

describe("thousands grouping", () => {
  it("uses the same separator as ru number formatting", () => {
    expect(GROUP).toMatch(/^[\u00a0\u202f]$/);
    expect(formatProfit("1000")).toBe(`+1${GROUP}000.00`);
  });

  it.each([
    ["1234.50", `+1${GROUP}234.50`],
    ["-12345678.90", `-12${GROUP}345${GROUP}678.90`],
    ["999.99", "+999.99"],
    ["-999.995", `-1${GROUP}000.00`],
    [
      "123456789012345678901.125",
      `+123${GROUP}456${GROUP}789${GROUP}012${GROUP}345${GROUP}678${GROUP}901.13`,
    ],
  ])("groups profit %s as %s", (input, expected) => {
    expect(formatProfit(input)).toBe(expected);
    expect(formatSignedProfit(input).text).toBe(expected);
  });

  it("groups ROI in percent", () => {
    expect(formatSignedRoi("12.3456")).toEqual({ text: `+1${GROUP}234.56`, sign: "positive" });
  });

  it("leaves hit rate below 100% ungrouped", () => {
    expect(formatRate("0.9999")).toBe("99.99");
    expect(formatRate("1")).toBe("100.00");
  });
});

describe("formatSignedRoi", () => {
  it.each([
    ["0.0412", { text: "+4.12", sign: "positive" }],
    ["-0.00005", { text: "-0.01", sign: "negative" }],
    ["0", { text: "0.00", sign: "zero" }],
  ])("shows %s as %o", (input, expected) => {
    expect(formatSignedRoi(input)).toEqual(expected);
  });
});

describe("formatRate", () => {
  it("shows a fraction as an unsigned percent", () => {
    expect(formatRate("0.45")).toBe("45.00");
  });
});

describe("formatSignedProfit", () => {
  it("returns the text and its sign", () => {
    expect(formatSignedProfit("-1")).toEqual({ text: "-1.00", sign: "negative" });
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

describe("formatDateTimeWithZone", () => {
  it("names the zone it shows the time in", () => {
    const instant = "2026-12-07T12:30:00Z";
    expect(formatDateTimeWithZone(instant, { locale: "ru", timeZone: "Europe/Moscow" })).toBe(
      "07.12.2026, 15:30 GMT+3",
    );
    expect(formatDateTimeWithZone(instant, { locale: "ru", timeZone: "UTC" })).toBe(
      "07.12.2026, 12:30 UTC",
    );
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

  it("accepts a leap day and fractional seconds", () => {
    expect(formatDateTime("2028-02-29T23:59:59.999Z", { locale: "ru", timeZone: "UTC" })).toBe(
      "29.02.2028, 23:59",
    );
  });

  it.each([
    "2026-12-07T21:30:00",
    "2026-12-07",
    "07.12.2026",
    "2026-13-40T00:00:00Z",
    "2026-02-30T00:00:00Z",
    "2027-02-29T00:00:00Z",
    "2026-12-07T24:00:00Z",
    "2026-12-07T21:60:00Z",
    "2026-12-07T21:30:60Z",
    "2026-12-07T21:30:00+24:00",
    "",
  ])("rejects %j, which is not an instant", (input) => {
    expect(() => formatDateTime(input, { locale: "ru", timeZone: "UTC" })).toThrow(TypeError);
  });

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

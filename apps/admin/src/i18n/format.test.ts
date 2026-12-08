import { describe, expect, it } from "vitest";
import { formatDay, formatInstant } from "./format.ts";

describe("formatDay", () => {
  it("shows a UTC day as it is, whatever the server's zone", () => {
    expect(formatDay("2026-12-31")).toBe("31.12.2026");
  });

  it.each(["31.12.2026", "2026-12-31T00:00:00Z", "2026-13-01", "2026-02-30", "2027-02-29", ""])(
    "rejects %j",
    (day) => {
      expect(() => formatDay(day)).toThrow();
    },
  );
});

describe("formatInstant", () => {
  it("shows the instant in UTC with the zone named", () => {
    expect(formatInstant("2026-12-07T21:30:00.000Z")).toBe("07.12.2026, 21:30 UTC");
  });

  it("shows seconds when asked", () => {
    expect(formatInstant("2026-12-07T21:30:05.123Z", { seconds: true })).toBe(
      "07.12.2026, 21:30:05 UTC",
    );
  });

  it("accepts an explicit offset", () => {
    expect(formatInstant("2026-12-08T00:30:00+03:00")).toBe("07.12.2026, 21:30 UTC");
  });

  it.each([
    "yesterday",
    "2026-12-07T21:30:00",
    "2026-12-07",
    "2026-02-30T00:00:00Z",
    "2026-12-07T24:00:00Z",
    "2026-12-07T21:60:00Z",
  ])("rejects %j, which is not an instant with an offset", (value) => {
    expect(() => formatInstant(value)).toThrow(TypeError);
  });
});

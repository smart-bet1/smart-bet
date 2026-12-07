import { describe, expect, it } from "vitest";
import { formatDay, formatInstant } from "./format.ts";

describe("formatDay", () => {
  it("shows a UTC day as it is, whatever the server's zone", () => {
    expect(formatDay("2026-12-31")).toBe("31.12.2026");
  });

  it.each(["31.12.2026", "2026-12-31T00:00:00Z", "2026-13-01", ""])("rejects %j", (day) => {
    expect(() => formatDay(day)).toThrow();
  });
});

describe("formatInstant", () => {
  it("shows the instant in UTC with the zone named", () => {
    expect(formatInstant("2026-12-07T21:30:00.000Z")).toBe("07.12.2026, 21:30 UTC");
  });

  it("rejects what is not an instant", () => {
    expect(() => formatInstant("yesterday")).toThrow(TypeError);
  });
});

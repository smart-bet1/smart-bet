import { describe, expect, it } from "vitest";
import { isStale, utcDayOf } from "./data-health.ts";

describe("utcDayOf", () => {
  it("covers the UTC day of the moment, whatever the time", () => {
    expect(utcDayOf(new Date("2026-12-10T23:59:59.999Z"))).toEqual({
      from: new Date("2026-12-10T00:00:00.000Z"),
      until: new Date("2026-12-11T00:00:00.000Z"),
    });
    expect(utcDayOf(new Date("2026-12-10T00:00:00.000Z")).from).toEqual(
      new Date("2026-12-10T00:00:00.000Z"),
    );
  });
});

describe("isStale", () => {
  const now = new Date("2026-12-10T12:00:00.000Z");
  const threeHours = 3 * 3600;

  it("is stale when nothing has been imported", () => {
    expect(isStale(null, now, threeHours)).toBe(true);
  });

  it("is fresh up to and including the limit", () => {
    expect(isStale(new Date("2026-12-10T11:00:00.000Z"), now, threeHours)).toBe(false);
    expect(isStale(new Date("2026-12-10T09:00:00.000Z"), now, threeHours)).toBe(false);
  });

  it("is stale past the limit", () => {
    expect(isStale(new Date("2026-12-10T08:59:59.999Z"), now, threeHours)).toBe(true);
  });
});

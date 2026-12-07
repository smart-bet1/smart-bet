import { describe, expect, it } from "vitest";
import { accessUntilDateSchema, lastDayWithAccess } from "./entitlements.ts";

describe("accessUntilDateSchema", () => {
  it("ends access at the start of the next UTC day", () => {
    expect(accessUntilDateSchema.parse("2026-12-31")).toEqual(new Date("2027-01-01T00:00:00Z"));
    expect(accessUntilDateSchema.parse("2028-02-28")).toEqual(new Date("2028-02-29T00:00:00Z"));
  });

  it.each(["2026-02-30", "2026-1-01", "2026-12-31T12:00:00Z", "31.12.2026", ""])(
    "refuses %j",
    (value) => {
      expect(accessUntilDateSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("lastDayWithAccess", () => {
  it.each([
    ["2027-01-01T00:00:00.000Z", "2026-12-31"],
    ["2028-02-29T00:00:00.000Z", "2028-02-28"],
    ["2028-03-01T00:00:00.000Z", "2028-02-29"],
    ["2026-12-08T00:00:00.000Z", "2026-12-07"],
  ])("shows %s as the day before, %s", (instant, day) => {
    expect(lastDayWithAccess(instant)).toBe(day);
  });

  it("is the inverse of accessUntilDateSchema", () => {
    for (const day of ["2026-12-31", "2028-02-29", "2027-01-01"])
      expect(lastDayWithAccess(accessUntilDateSchema.parse(day).toISOString())).toBe(day);
  });

  it("takes one day off an instant that is not midnight, such as access ended at once", () => {
    expect(lastDayWithAccess("2026-12-07T12:34:00.000Z")).toBe("2026-12-06");
    expect(lastDayWithAccess("2026-12-07T00:00:00.001Z")).toBe("2026-12-06");
  });

  it("refuses what is not an instant", () => {
    expect(() => lastDayWithAccess("someday")).toThrow(TypeError);
  });
});

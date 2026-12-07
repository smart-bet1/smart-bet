import { describe, expect, it } from "vitest";
import { accessUntilDateSchema } from "./entitlements.ts";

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

import { describe, expect, it } from "vitest";
import { accessChangeRequestSchema, usersCursor, usersCursorSchema } from "./admin.ts";

describe("usersCursorSchema", () => {
  it("reads back what usersCursor wrote", () => {
    const row = { createdAt: "2026-12-07T12:00:00.000Z", id: "a1b2-C3_d" };
    expect(usersCursorSchema.parse(usersCursor(row))).toEqual({
      createdAt: new Date(row.createdAt),
      id: row.id,
    });
  });

  it.each([
    "",
    "x",
    "2026-12-07T12:00:00Z_a",
    "2026-12-07T12:00:00.000Z_",
    "2026-13-40T12:00:00.000Z_a",
  ])("refuses %j", (value) => {
    expect(usersCursorSchema.safeParse(value).success).toBe(false);
  });
});

describe("accessChangeRequestSchema", () => {
  it("takes a last day or an end, never both", () => {
    expect(accessChangeRequestSchema.parse({ until: "2026-12-31" })).toEqual({
      until: new Date("2027-01-01T00:00:00Z"),
    });
    expect(accessChangeRequestSchema.parse({ end: true })).toEqual({ end: true });
    for (const body of [{}, { end: false }, { until: "2026-12-31", end: true }])
      expect(accessChangeRequestSchema.safeParse(body).success).toBe(false);
  });
});

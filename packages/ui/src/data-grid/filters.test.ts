import { describe, expect, it } from "vitest";
import { dateRangeValue, withFilterValue } from "./filters.ts";

describe("withFilterValue", () => {
  it("adds and replaces a column's value, leaving the others", () => {
    const start = { home: "Ком", win1: "2" };
    expect(withFilterValue(start, "win1", "2.1")).toEqual({ home: "Ком", win1: "2.1" });
    expect(withFilterValue(start, "draw", "3")).toEqual({ home: "Ком", win1: "2", draw: "3" });
    expect(start).toEqual({ home: "Ком", win1: "2" });
  });

  it.each([
    ["an empty string", ""],
    ["a date range with both ends empty", { from: "", to: "" }],
  ])("drops the column for %s", (_name, value) => {
    expect(
      withFilterValue({ date: { from: "2026-01-01", to: "" }, home: "x" }, "date", value),
    ).toEqual({ home: "x" });
  });

  it("keeps a date range with one open end, in its from/to shape", () => {
    expect(withFilterValue({}, "date", { from: "", to: "2026-03-01" })).toEqual({
      date: { from: "", to: "2026-03-01" },
    });
  });

  it("keeps whitespace and a range with only a start: they are not empty", () => {
    expect(withFilterValue({}, "home", " ")).toEqual({ home: " " });
    expect(withFilterValue({}, "date", { from: "2026-01-01", to: "" })).toEqual({
      date: { from: "2026-01-01", to: "" },
    });
  });

  it("does not keep a column whose filter was never set", () => {
    expect(withFilterValue({}, "home", "")).toEqual({});
  });
});

describe("dateRangeValue", () => {
  it("reads a missing or text value as an empty range", () => {
    expect(dateRangeValue(undefined)).toEqual({ from: "", to: "" });
    expect(dateRangeValue("2")).toEqual({ from: "", to: "" });
    expect(dateRangeValue({ from: "a", to: "b" })).toEqual({ from: "a", to: "b" });
  });
});

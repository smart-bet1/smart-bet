import { describe, expect, it } from "vitest";
import { headerShift } from "./header-shift.ts";

const base = { areaTop: 100, areaHeight: 600, headerHeight: 60 };

describe("headerShift", () => {
  it("leaves the header rows in place while the grid's top is in sight", () => {
    expect(headerShift(base)).toBe(0);
    expect(headerShift({ ...base, areaTop: 0 })).toBe(0);
  });

  it("moves them down as far as the page has scrolled past the grid's top", () => {
    expect(headerShift({ ...base, areaTop: -250 })).toBe(250);
  });

  it("stops at the grid's bottom, so they never leave it", () => {
    expect(headerShift({ ...base, areaTop: -580 })).toBe(540);
    expect(headerShift({ ...base, areaTop: -5000 })).toBe(540);
  });

  it("never moves header rows taller than the grid", () => {
    expect(headerShift({ areaTop: -100, areaHeight: 40, headerHeight: 60 })).toBe(0);
  });
});

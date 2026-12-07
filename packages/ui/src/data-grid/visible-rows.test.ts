import { describe, expect, it } from "vitest";
import { visibleRows } from "./visible-rows.ts";

const base = {
  rowCount: 1000,
  rowHeight: 20,
  scrollTop: 0,
  viewportHeight: 200,
  bodyOffset: 40,
  overscan: 5,
};

describe("visibleRows", () => {
  it("renders the first screen plus overscan at the top", () => {
    expect(visibleRows(base)).toEqual({ start: 0, end: 15, paddingTop: 0, paddingBottom: 19700 });
  });

  it("skips the rows scrolled past, counting the header", () => {
    // 1040 px scrolled = 1000 px of body = 50 rows; 10 rows in view.
    expect(visibleRows({ ...base, scrollTop: 1040 })).toEqual({
      start: 45,
      end: 65,
      paddingTop: 900,
      paddingBottom: 18700,
    });
  });

  it("stops at the last row", () => {
    const rows = visibleRows({ ...base, scrollTop: 20_000 });
    expect(rows.end).toBe(1000);
    expect(rows.paddingBottom).toBe(0);
    expect(rows.paddingTop + (rows.end - rows.start) * 20).toBe(20_000);
  });

  it("keeps the total height constant wherever it scrolls", () => {
    for (const scrollTop of [0, 333, 7777, 19_999]) {
      const rows = visibleRows({ ...base, scrollTop });
      expect(rows.paddingTop + (rows.end - rows.start) * 20 + rows.paddingBottom).toBe(20_000);
    }
  });

  it("renders every row of a short list", () => {
    expect(visibleRows({ ...base, rowCount: 3 })).toEqual({
      start: 0,
      end: 3,
      paddingTop: 0,
      paddingBottom: 0,
    });
  });

  it("renders nothing for no rows and everything before a row is measured", () => {
    expect(visibleRows({ ...base, rowCount: 0 })).toEqual({
      start: 0,
      end: 0,
      paddingTop: 0,
      paddingBottom: 0,
    });
    expect(visibleRows({ ...base, rowHeight: 0 }).end).toBe(1000);
  });
});

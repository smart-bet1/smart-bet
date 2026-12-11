import { describe, expect, it } from "vitest";
import { nextCursor, takePage } from "./index.ts";

describe("keyset page helpers", () => {
  it("uses the last returned row rather than the extra row", () => {
    const { items, more } = takePage([3, 2, 1], 2);
    expect(items).toEqual([3, 2]);
    expect(more).toBe(true);
    expect(nextCursor(items, more, String)).toBe("2");
  });

  it("leaves the continuation null on full, short, and empty final pages", () => {
    for (const rows of [[3, 2], [3], []]) {
      const { items, more } = takePage(rows, 2);
      expect(items).toEqual(rows);
      expect(more).toBe(false);
      expect(nextCursor(items, more, String)).toBeNull();
    }
    expect(nextCursor([], true, String)).toBeNull();
  });
});

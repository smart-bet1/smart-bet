import { describe, expect, it } from "vitest";
import { applyOf, dayOf, firstEndOf, followedDraft, localDateOf, pickDay } from "./selection.ts";

const EMPTY = { from: "", to: "" };

describe("pickDay", () => {
  it("sets the start, then the end", () => {
    const start = pickDay(EMPTY, "from", "2025-03-01");
    expect(start).toEqual({ range: { from: "2025-03-01", to: "" }, next: "to" });
    expect(pickDay(start.range, start.next, "2025-03-31")).toEqual({
      range: { from: "2025-03-01", to: "2025-03-31" },
      next: "from",
    });
  });

  it("sets only the end of an open range", () => {
    expect(pickDay(EMPTY, "to", "2025-03-31")).toEqual({
      range: { from: "", to: "2025-03-31" },
      next: "from",
    });
  });

  it("keeps a one-day range", () => {
    expect(pickDay({ from: "2025-03-05", to: "" }, "to", "2025-03-05").range).toEqual({
      from: "2025-03-05",
      to: "2025-03-05",
    });
  });

  it("begins a new range from an end picked before the start", () => {
    expect(pickDay({ from: "2025-03-10", to: "" }, "to", "2025-03-02")).toEqual({
      range: { from: "2025-03-02", to: "" },
      next: "to",
    });
  });

  it("drops the end when the new start comes after it", () => {
    expect(pickDay({ from: "2025-03-01", to: "2025-03-05" }, "from", "2025-03-09").range).toEqual({
      from: "2025-03-09",
      to: "",
    });
    expect(pickDay({ from: "2025-03-01", to: "2025-03-05" }, "from", "2025-03-03").range).toEqual({
      from: "2025-03-03",
      to: "2025-03-05",
    });
  });
});

describe("firstEndOf", () => {
  it("continues with the end when only the start is chosen", () => {
    expect(firstEndOf({ from: "2025-03-01", to: "" })).toBe("to");
    expect(firstEndOf(EMPTY)).toBe("from");
    expect(firstEndOf({ from: "2025-03-01", to: "2025-03-02" })).toBe("from");
    expect(firstEndOf({ from: "", to: "2025-03-02" })).toBe("from");
  });
});

describe("localDateOf and dayOf", () => {
  it("round-trips a calendar date through a local Date", () => {
    const date = localDateOf("2025-03-01");
    expect(date?.getFullYear()).toBe(2025);
    expect(date?.getMonth()).toBe(2);
    expect(date?.getDate()).toBe(1);
    expect(date === null ? null : dayOf(date)).toBe("2025-03-01");
  });

  it("refuses what is not a date", () => {
    expect(localDateOf("")).toBeNull();
    expect(localDateOf("2025-02-30")).toBeNull();
    expect(localDateOf("01.03.2025")).toBeNull();
  });
});

describe("followedDraft", () => {
  const utc = { from: "2026-12-06", to: "2026-12-12" };
  const moscow = { from: "2026-12-07", to: "2026-12-13" };

  it("follows a moved value while the draft is untouched", () => {
    expect(followedDraft(utc, utc, moscow)).toEqual(moscow);
  });

  it("keeps a draft the user changed", () => {
    const picked = { from: "2026-12-01", to: "" };
    expect(followedDraft(picked, utc, moscow)).toBe(picked);
  });
});

describe("applyOf", () => {
  const days = { from: "2025-03-01", to: "2025-03-31" };

  it("does nothing for the applied value, so a chosen period stays", () => {
    expect(applyOf({ ...days }, days)).toBe("none");
    expect(applyOf(EMPTY, EMPTY)).toBe("none");
  });

  it("clears for an emptied draft and applies other days", () => {
    expect(applyOf(EMPTY, days)).toBe("clear");
    expect(applyOf({ from: "2025-03-01", to: "" }, days)).toBe("apply");
  });
});

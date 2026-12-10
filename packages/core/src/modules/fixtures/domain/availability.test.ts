import { describe, expect, it } from "vitest";
import { priceAvailableAt, resultAvailableAt } from "./availability.ts";

const kickoff = new Date("2026-05-01T18:00:00Z");

describe("priceAvailableAt", () => {
  it("is the receipt time for a price received before kickoff", () => {
    expect(priceAvailableAt(new Date("2026-05-01T16:00:00Z"), kickoff)).toEqual(
      new Date("2026-05-01T16:00:00Z"),
    );
  });

  it("is the kickoff for a price received after it, like the archive", () => {
    expect(priceAvailableAt(new Date("2026-12-10T09:00:00Z"), kickoff)).toEqual(kickoff);
  });

  it("is the kickoff for a price received exactly at kickoff", () => {
    expect(priceAvailableAt(new Date(kickoff), kickoff)).toEqual(kickoff);
  });
});

describe("resultAvailableAt", () => {
  it("is the receipt time for a result received within 3 hours of kickoff", () => {
    expect(resultAvailableAt(new Date("2026-05-01T19:55:00Z"), kickoff)).toEqual(
      new Date("2026-05-01T19:55:00Z"),
    );
  });

  it("is kickoff + 3 h for a result received later, like the archive", () => {
    expect(resultAvailableAt(new Date("2026-12-10T09:00:00Z"), kickoff)).toEqual(
      new Date("2026-05-01T21:00:00Z"),
    );
  });

  it("refuses a result received before kickoff: it cannot be the final score", () => {
    expect(() => resultAvailableAt(new Date("2026-05-01T17:59:59Z"), kickoff)).toThrow(
      /not after its kickoff/,
    );
  });

  it("refuses a result received exactly at kickoff", () => {
    expect(() => resultAvailableAt(new Date(kickoff), kickoff)).toThrow(/not after its kickoff/);
  });

  it("is kickoff + 3 h for a result received exactly then", () => {
    expect(resultAvailableAt(new Date("2026-05-01T21:00:00Z"), kickoff)).toEqual(
      new Date("2026-05-01T21:00:00Z"),
    );
  });
});

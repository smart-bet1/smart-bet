import { describe, expect, it } from "vitest";
import { betTicks, profitTicks } from "./chart-ticks.ts";

describe("profitTicks", () => {
  it("labels a small range with whole units around break-even", () => {
    expect(profitTicks([-1], 6)).toEqual({ domain: [-1, 0], ticks: [-1, 0] });
    expect(profitTicks([0.85, -0.15, 1.4], 6)).toEqual({ domain: [-1, 2], ticks: [-1, 0, 1, 2] });
  });

  it("keeps break-even in view and as a tick when the curve stays on one side", () => {
    const { domain, ticks } = profitTicks([-37.89, -92.89, -60], 6);
    expect(domain).toEqual([-100, 0]);
    expect(ticks).toEqual([-100, -80, -60, -40, -20, 0]);
  });

  it("puts 0 among round ticks when the range crosses it", () => {
    expect(profitTicks([1.4, -37.89, -92.89, 12], 6)).toEqual({
      domain: [-100, 50],
      ticks: [-100, -50, 0, 50],
    });
  });

  it("covers a large range with at most the asked number of round ticks", () => {
    const values = Array.from({ length: 5000 }, (_, i) => (i % 7) * 431.37 - 1250.5);
    expect(profitTicks(values, 6)).toEqual({
      domain: [-2000, 2000],
      ticks: [-2000, -1000, 0, 1000, 2000],
    });
  });

  it("gives a flat curve at break-even a range to draw in", () => {
    expect(profitTicks([0, 0], 6)).toEqual({ domain: [0, 1], ticks: [0, 1] });
  });

  it("never asks for more ticks than allowed, and always covers the values and break-even", () => {
    for (const values of [[0.5], [-0.5, 0.3], [-7, 7], [-999, 12], [123456], [-123456, 54321]]) {
      const { domain, ticks } = profitTicks(values, 6);
      expect(ticks.length).toBeLessThanOrEqual(6);
      expect(ticks).toContain(0);
      expect(domain[0]).toBeLessThanOrEqual(Math.min(...values));
      expect(domain[1]).toBeGreaterThanOrEqual(Math.max(...values));
    }
  });
});

describe("betTicks", () => {
  it("labels every bet when there are few", () => {
    expect(betTicks(1, 6)).toEqual({ domain: [1, 1], ticks: [1] });
    expect(betTicks(4, 6)).toEqual({ domain: [1, 4], ticks: [1, 2, 3, 4] });
  });

  it("starts at the first bet and steps by a round count", () => {
    expect(betTicks(9, 6).ticks).toEqual([1, 2, 4, 6, 8]);
    expect(betTicks(215, 6).ticks).toEqual([1, 50, 100, 150, 200]);
  });

  it("keeps thousands of bets to at most the asked number of ticks", () => {
    const { domain, ticks } = betTicks(4321, 6);
    expect(domain).toEqual([1, 4321]);
    expect(ticks).toEqual([1, 1000, 2000, 3000, 4000]);
  });

  it("never asks for more ticks than allowed", () => {
    for (const bets of [1, 2, 7, 11, 99, 100, 101, 999, 1001, 25000]) {
      const { ticks } = betTicks(bets, 6);
      expect(ticks.length).toBeLessThanOrEqual(6);
      expect(ticks[0]).toBe(1);
      expect(ticks.at(-1)).toBeLessThanOrEqual(bets);
    }
  });
});

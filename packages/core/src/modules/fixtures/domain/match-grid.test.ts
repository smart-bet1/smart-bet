import { describe, expect, it } from "vitest";
import { oddsFilterWindow } from "./match-grid.ts";

describe("oddsFilterWindow", () => {
  it.each([
    ["2", "1.999", "2.001"],
    ["2.1", "2.099", "2.101"],
    ["2.15", "2.149", "2.151"],
    ["2.10", "2.099", "2.101"],
    ["1.0005", "0.9995", "1.0015"],
    ["10", "9.999", "10.001"],
  ])("%s matches %s to %s, both included", (value, min, max) => {
    expect(oddsFilterWindow(value)).toEqual({ min, max });
  });

  it.each([
    "",
    "2.",
    ".5",
    "-1",
    "2.12345",
    "123456",
    "2,1",
    "1e2",
    " 2.1",
    "Infinity",
    "1",
    "1.0",
    "0.5",
    "0",
  ])("refuses %j", (value) => {
    expect(oddsFilterWindow(value)).toBeNull();
  });
});

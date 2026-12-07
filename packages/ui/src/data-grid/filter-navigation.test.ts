import { describe, expect, it } from "vitest";
import { type FilterKey, filterArrowStep } from "./filter-navigation.ts";

const text = (key: string, caret: number, length: number, more: Partial<FilterKey> = {}) => ({
  key,
  modified: false,
  controlType: "text",
  selectionStart: caret,
  selectionEnd: caret,
  valueLength: length,
  ...more,
});

describe("filterArrowStep", () => {
  it.each([
    ["right at the end", text("ArrowRight", 3, 3), 1],
    ["right inside the text", text("ArrowRight", 1, 3), 0],
    ["left at the start", text("ArrowLeft", 0, 3), -1],
    ["left inside the text", text("ArrowLeft", 2, 3), 0],
    ["right in an empty input", text("ArrowRight", 0, 0), 1],
    ["left in an empty input", text("ArrowLeft", 0, 0), -1],
    ["right with a selection", text("ArrowRight", 0, 3, { selectionEnd: 3 }), 0],
    ["right with Shift held", text("ArrowRight", 3, 3, { modified: true }), 0],
    ["other keys", text("ArrowDown", 3, 3), 0],
    ["an input without a caret", text("ArrowRight", 0, 0, { selectionStart: null }), 0],
    ["right on a select", text("ArrowRight", 0, 0, { controlType: "select" }), 1],
    ["left on a select", text("ArrowLeft", 0, 0, { controlType: "select" }), -1],
    ["right on a date input", text("ArrowRight", 0, 0, { controlType: "date" }), 0],
  ])("%s → %i", (_name, event, step) => {
    expect(filterArrowStep(event)).toBe(step);
  });
});

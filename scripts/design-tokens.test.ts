// WCAG AA contrast for every text-on-surface pair the design system uses, computed from the token
// values in packages/ui/src/styles/globals.css, so a token change that breaks contrast fails CI.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../packages/ui/src/styles/globals.css", import.meta.url), "utf8");

function tokens(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block in globals.css`);
  const block = css.slice(start, css.indexOf("}", start));
  const declarations = block.matchAll(/--([\w-]+):\s*([^;]+);/g);
  return new Map([...declarations].map(([, name = "", value = ""]) => [name, value.trim()]));
}

const THEMES = { light: tokens(":root,\n.light"), dark: tokens(".dark") };

function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`token value ${hex} is not #rrggbb`);
  const [r, g, b] = match.slice(1).map((part) => {
    const c = Number.parseInt(part, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_ON = ["background", "card", "popover", "muted", "header", "row-alt", "row-current"];

// [text token, surface token, minimum ratio]. 4.5 is AA for normal text; 3 is AA for focus
// indicators and other non-text UI (WCAG 1.4.11).
const PAIRS: [string, string, number][] = [
  ...TEXT_ON.flatMap((surface): [string, string, number][] =>
    ["foreground", "muted-foreground", "positive", "negative"].map((text) => [text, surface, 4.5]),
  ),
  ["warning-foreground", "background", 4.5],
  ["warning-foreground", "card", 4.5],
  ["card-foreground", "card", 4.5],
  ["popover-foreground", "popover", 4.5],
  ["header-foreground", "header", 4.5],
  ["row-current-foreground", "row-current", 4.5],
  ["primary-foreground", "primary", 4.5],
  ["secondary-foreground", "secondary", 4.5],
  ["accent-foreground", "accent", 4.5],
  ["destructive-foreground", "destructive", 4.5],
  ["win-foreground", "win", 4.5],
  ["half-win-foreground", "half-win", 4.5],
  ["half-loss-foreground", "half-loss", 4.5],
  ["void-foreground", "void", 4.5],
  ["warning-foreground", "warning", 4.5],
  ["muted-foreground", "warning", 4.5],
  ...TEXT_ON.map((surface): [string, string, number] => ["warning-icon", surface, 3]),
  ["ring", "background", 3],
  ["ring", "card", 3],
];

// Every colour utility in `@theme inline` maps to a theme variable: `--color-win: var(--win)`.
const THEME_INLINE = css.slice(css.indexOf("@theme inline {"));
const MAPPED = [
  ...THEME_INLINE.slice(0, THEME_INLINE.indexOf("}")).matchAll(
    /--color-[\w-]+:\s*var\(--([\w-]+)\)/g,
  ),
].map(([, name = ""]) => name);

it("defines the same tokens in both themes, radius aside", () => {
  const light = [...THEMES.light.keys()].filter((name) => name !== "radius").sort();
  expect([...THEMES.dark.keys()].sort()).toEqual(light);
  expect(THEMES.light.has("radius")).toBe(true);
});

it("defines every token that @theme inline maps", () => {
  expect(MAPPED.length).toBeGreaterThan(0);
  for (const name of MAPPED) {
    expect(THEMES.light.has(name), `light --${name}`).toBe(true);
    expect(THEMES.dark.has(name), `dark --${name}`).toBe(true);
  }
});

it("computes WCAG contrast ratios", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
});

describe.each(Object.entries(THEMES))("%s theme", (_name, values) => {
  it("defines every token as #rrggbb", () => {
    for (const [name, value] of values) {
      if (name === "radius") continue;
      expect(value, name).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it.each(PAIRS)("%s on %s meets %d:1", (text, surface, minimum) => {
    const ratio = contrast(values.get(text) ?? "missing", values.get(surface) ?? "missing");
    expect(ratio).toBeGreaterThanOrEqual(minimum);
  });
});

import { describe, expect, it } from "vitest";
import { THEME_STORAGE_KEY, themeInitScript } from "./theme.ts";

// Runs the inline <head> script against a stub browser: stored preference and system setting in,
// the `dark` class on <html> out.
function run(stored: string | null, systemDark: boolean, storageThrows = false) {
  const classes = new Set<string>();
  const listeners: Record<string, () => void> = {};
  const window = {
    localStorage: {
      getItem: (key: string) => {
        if (storageThrows) throw new Error("blocked");
        return key === THEME_STORAGE_KEY ? stored : null;
      },
    },
    matchMedia: () => ({
      matches: systemDark,
      addEventListener: (type: string, fn: () => void) => {
        listeners[`media:${type}`] = fn;
      },
    }),
    addEventListener: (type: string, fn: () => void) => {
      listeners[type] = fn;
    },
  };
  const document = {
    documentElement: {
      classList: {
        toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
      },
    },
  };
  new Function("window", "document", themeInitScript)(window, document);
  return { dark: classes.has("dark"), listeners };
}

describe("themeInitScript", () => {
  it.each([
    ["dark", false, true],
    ["light", true, false],
    ["system", true, true],
    ["system", false, false],
    [null, true, true],
    ["garbage", false, false],
  ])("stored %s, system dark %s → dark %s", (stored, systemDark, dark) => {
    expect(run(stored, systemDark).dark).toBe(dark);
  });

  it("falls back to the system theme when storage is blocked", () => {
    expect(run(null, true, true).dark).toBe(true);
  });

  it("follows system changes and other tabs", () => {
    const { listeners } = run(null, false);
    expect(Object.keys(listeners).sort()).toEqual(["media:change", "storage"]);
  });
});

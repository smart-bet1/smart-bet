import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseTheme, readThemePreference, subscribeToTheme, themeInitScript } from "./theme.ts";

// A stub browser: localStorage, the system dark setting, window events and the <html> class list.
function stubBrowser(initial: { stored?: string | null; systemDark?: boolean; blocked?: boolean }) {
  const state = { stored: initial.stored ?? null, systemDark: initial.systemDark ?? false };
  const classes = new Set<string>();
  const mediaListeners: (() => void)[] = [];
  const windowListeners = new Map<string, ((event: unknown) => void)[]>();
  const window = {
    localStorage: {
      getItem: (key: string) => {
        if (initial.blocked) throw new Error("blocked");
        return key === "smart-bet-theme" ? state.stored : null;
      },
      setItem: (_key: string, value: string) => {
        if (initial.blocked) throw new Error("blocked");
        state.stored = value;
      },
    },
    matchMedia: () => ({
      get matches() {
        return state.systemDark;
      },
      addEventListener: (_type: string, fn: () => void) => mediaListeners.push(fn),
    }),
    addEventListener: (type: string, fn: (event: unknown) => void) =>
      windowListeners.set(type, [...(windowListeners.get(type) ?? []), fn]),
    removeEventListener: (type: string, fn: (event: unknown) => void) =>
      windowListeners.set(
        type,
        (windowListeners.get(type) ?? []).filter((listener) => listener !== fn),
      ),
    dispatchEvent: (event: { type: string }) => {
      for (const fn of windowListeners.get(event.type) ?? []) fn(event);
      return true;
    },
  };
  const document = {
    documentElement: {
      dataset: {} as Record<string, string | undefined>,
      classList: {
        toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
      },
    },
  };
  return {
    state,
    window,
    document,
    isDark: () => classes.has("dark"),
    systemChanges: () => {
      for (const fn of mediaListeners) fn();
    },
    // localStorage is shared between tabs: the write lands first, then this tab gets the event.
    otherTabWrites: (key: string, newValue: string | null) => {
      if (key === "smart-bet-theme") state.stored = newValue;
      window.dispatchEvent({ type: "storage", key, newValue } as { type: string });
    },
  };
}

// Runs the exact string that the app inlines in <head>.
function runInitScript(browser: ReturnType<typeof stubBrowser>) {
  new Function("window", "document", themeInitScript)(browser.window, browser.document);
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
    const browser = stubBrowser({ stored, systemDark });
    runInitScript(browser);
    expect(browser.isDark()).toBe(dark);
  });

  it("falls back to the system theme when storage is blocked", async () => {
    const browser = stubBrowser({ systemDark: true, blocked: true });
    runInitScript(browser);
    expect(browser.isDark()).toBe(true);
  });

  it("follows system changes while the preference is system", async () => {
    const browser = stubBrowser({ stored: "system", systemDark: false });
    runInitScript(browser);
    browser.state.systemDark = true;
    browser.systemChanges();
    expect(browser.isDark()).toBe(true);
  });

  it("ignores system changes under an explicit preference", async () => {
    const browser = stubBrowser({ stored: "light", systemDark: false });
    runInitScript(browser);
    browser.state.systemDark = true;
    browser.systemChanges();
    expect(browser.isDark()).toBe(false);
  });

  it("follows a choice made in another tab and ignores other keys", async () => {
    const browser = stubBrowser({ stored: "light" });
    runInitScript(browser);
    browser.otherTabWrites("unrelated", "dark");
    expect(browser.isDark()).toBe(false);
    browser.otherTabWrites("smart-bet-theme", "dark");
    expect(browser.isDark()).toBe(true);
  });
});

describe("chooseTheme", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // chooseTheme uses the browser globals; the init script gets the same stub as arguments.
  function stub(initial: Parameters<typeof stubBrowser>[0]) {
    const browser = stubBrowser(initial);
    vi.stubGlobal("window", browser.window);
    vi.stubGlobal("document", browser.document);
    vi.stubGlobal(
      "Event",
      class {
        readonly type: string;
        constructor(type: string) {
          this.type = type;
        }
      },
    );
    return browser;
  }

  it("stores, applies and announces the choice", () => {
    const browser = stub({ stored: null, systemDark: false });
    const onChange = vi.fn();
    subscribeToTheme(onChange);
    chooseTheme("dark");
    expect(browser.state.stored).toBe("dark");
    expect(browser.isDark()).toBe(true);
    expect(readThemePreference()).toBe("dark");
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("still applies and reports the choice when storage is blocked", () => {
    const browser = stub({ systemDark: false, blocked: true });
    expect(readThemePreference()).toBe("system");
    chooseTheme("dark");
    expect(browser.isDark()).toBe(true);
    expect(readThemePreference()).toBe("dark");
    chooseTheme("light");
    expect(browser.isDark()).toBe(false);
    expect(readThemePreference()).toBe("light");
  });

  it("keeps a choice made without storage when the system theme changes", () => {
    const browser = stub({ systemDark: false, blocked: true });
    runInitScript(browser);
    chooseTheme("light");
    browser.state.systemDark = true;
    browser.systemChanges();
    expect(browser.isDark()).toBe(false);
    expect(readThemePreference()).toBe("light");
  });

  it.each([
    ["light", false],
    ["light", true],
    ["dark", false],
    ["dark", true],
    ["system", false],
    ["system", true],
  ] as const)("agrees with the init script for %s, system dark %s", (preference, systemDark) => {
    const fromScript = stubBrowser({ stored: preference, systemDark });
    runInitScript(fromScript);
    const fromToggle = stub({ systemDark });
    chooseTheme(preference);
    expect(fromToggle.isDark()).toBe(fromScript.isDark());
  });

  it("follows a choice made in another tab and ignores other keys", () => {
    const browser = stub({ stored: null });
    const onChange = vi.fn();
    const unsubscribe = subscribeToTheme(onChange);
    chooseTheme("dark");
    browser.otherTabWrites("unrelated", "x");
    expect(onChange).toHaveBeenCalledOnce();
    browser.otherTabWrites("smart-bet-theme", "light");
    expect(readThemePreference()).toBe("light");
    expect(onChange).toHaveBeenCalledTimes(2);
    unsubscribe();
    chooseTheme("system");
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

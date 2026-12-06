import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
    otherTabWrites: (key: string, newValue: string | null) =>
      window.dispatchEvent({ type: "storage", key, newValue } as { type: string }),
  };
}

// Runs the exact string that the app inlines in <head>.
async function runInitScript(browser: ReturnType<typeof stubBrowser>) {
  const { themeInitScript } = await import("./theme.ts");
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
  ])("stored %s, system dark %s → dark %s", async (stored, systemDark, dark) => {
    const browser = stubBrowser({ stored, systemDark });
    await runInitScript(browser);
    expect(browser.isDark()).toBe(dark);
  });

  it("falls back to the system theme when storage is blocked", async () => {
    const browser = stubBrowser({ systemDark: true, blocked: true });
    await runInitScript(browser);
    expect(browser.isDark()).toBe(true);
  });

  it("follows system changes while the preference is system", async () => {
    const browser = stubBrowser({ stored: "system", systemDark: false });
    await runInitScript(browser);
    browser.state.systemDark = true;
    browser.systemChanges();
    expect(browser.isDark()).toBe(true);
  });

  it("ignores system changes under an explicit preference", async () => {
    const browser = stubBrowser({ stored: "light", systemDark: false });
    await runInitScript(browser);
    browser.state.systemDark = true;
    browser.systemChanges();
    expect(browser.isDark()).toBe(false);
  });

  it("follows a choice made in another tab and ignores other keys", async () => {
    const browser = stubBrowser({ stored: "light" });
    await runInitScript(browser);
    browser.otherTabWrites("unrelated", "dark");
    expect(browser.isDark()).toBe(false);
    browser.otherTabWrites("smart-bet-theme", "dark");
    expect(browser.isDark()).toBe(true);
  });
});

describe("chooseTheme", () => {
  let browser: ReturnType<typeof stubBrowser>;

  beforeEach(() => {
    // theme.ts keeps the last choice in module state; start every test from a fresh module.
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stub(initial: Parameters<typeof stubBrowser>[0]) {
    browser = stubBrowser(initial);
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
  }

  it("stores, applies and announces the choice", async () => {
    stub({ stored: null, systemDark: false });
    const { chooseTheme, readThemePreference, subscribeToTheme } = await import("./theme.ts");
    const onChange = vi.fn();
    subscribeToTheme(onChange);
    chooseTheme("dark");
    expect(browser.state.stored).toBe("dark");
    expect(browser.isDark()).toBe(true);
    expect(readThemePreference()).toBe("dark");
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("still applies and reports the choice when storage is blocked", async () => {
    stub({ systemDark: false, blocked: true });
    const { chooseTheme, readThemePreference } = await import("./theme.ts");
    expect(readThemePreference()).toBe("system");
    chooseTheme("dark");
    expect(browser.isDark()).toBe(true);
    expect(readThemePreference()).toBe("dark");
    chooseTheme("light");
    expect(browser.isDark()).toBe(false);
    expect(readThemePreference()).toBe("light");
  });

  it("lets another tab's choice replace this page's", async () => {
    stub({ stored: null });
    const { chooseTheme, readThemePreference, subscribeToTheme } = await import("./theme.ts");
    const onChange = vi.fn();
    const unsubscribe = subscribeToTheme(onChange);
    chooseTheme("dark");
    browser.state.stored = "light";
    browser.otherTabWrites("unrelated", "x");
    expect(readThemePreference()).toBe("dark");
    browser.otherTabWrites("smart-bet-theme", "light");
    expect(readThemePreference()).toBe("light");
    expect(onChange).toHaveBeenCalledTimes(2);
    unsubscribe();
    chooseTheme("system");
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

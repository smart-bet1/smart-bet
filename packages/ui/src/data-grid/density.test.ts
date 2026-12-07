import { afterEach, describe, expect, it, vi } from "vitest";

const KEY = "smart-bet-grid-density";

// A stub browser: localStorage that may be blocked, window events and the <html> dataset.
function stubBrowser(initial: { stored?: string | null; blocked?: boolean }) {
  const state = { stored: initial.stored ?? null, blocked: initial.blocked ?? false };
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const window = {
    localStorage: {
      getItem: (key: string) => {
        if (state.blocked) throw new Error("blocked");
        return key === KEY ? state.stored : null;
      },
      setItem: (key: string, value: string) => {
        if (state.blocked) throw new Error("blocked");
        if (key === KEY) state.stored = value;
      },
    },
    addEventListener: (type: string, fn: (event: unknown) => void) =>
      listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    removeEventListener: (type: string, fn: (event: unknown) => void) =>
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((listener) => listener !== fn),
      ),
    dispatchEvent: (event: { type: string }) => {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
      return true;
    },
  };
  const document = { documentElement: { dataset: {} as Record<string, string | undefined> } };
  return {
    state,
    window,
    document,
    attribute: () => document.documentElement.dataset.gridDensity,
    // localStorage is shared between tabs: the write lands first, then this tab gets the event.
    otherTabWrites: (key: string, value: string) => {
      if (key === KEY) state.stored = value;
      window.dispatchEvent({ type: "storage", key } as { type: string });
    },
  };
}

async function load(browser: ReturnType<typeof stubBrowser>) {
  vi.stubGlobal("window", browser.window);
  vi.stubGlobal("document", browser.document);
  return import("./density.ts");
}

function runInitScript(browser: ReturnType<typeof stubBrowser>, script: string) {
  new Function("window", "document", script)(browser.window, browser.document);
}

describe("densityInitScript", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["comfortable", "comfortable"],
    ["compact", "compact"],
    [null, "compact"],
    ["garbage", "compact"],
  ])("stored %s sets data-grid-density to %s", async (stored, expected) => {
    const browser = stubBrowser({ stored });
    const { densityInitScript } = await load(browser);
    runInitScript(browser, densityInitScript);
    expect(browser.attribute()).toBe(expected);
  });

  it("falls back to the default when storage is blocked", async () => {
    const browser = stubBrowser({ blocked: true });
    const { densityInitScript } = await load(browser);
    expect(() => runInitScript(browser, densityInitScript)).not.toThrow();
    expect(browser.attribute()).toBe("compact");
  });

  it("follows another tab, resets on an invalid value and ignores other keys", async () => {
    const browser = stubBrowser({ stored: "compact" });
    const { densityInitScript } = await load(browser);
    runInitScript(browser, densityInitScript);
    browser.otherTabWrites("smart-bet-theme", "dark");
    expect(browser.attribute()).toBe("compact");
    browser.otherTabWrites(KEY, "comfortable");
    expect(browser.attribute()).toBe("comfortable");
    browser.otherTabWrites(KEY, "garbage");
    expect(browser.attribute()).toBe("compact");
  });
});

describe("grid density", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["comfortable", "comfortable"],
    ["compact", "compact"],
    [null, "compact"],
    ["garbage", "compact"],
  ])("stored %s reads as %s after the init script", async (stored, expected) => {
    const browser = stubBrowser({ stored });
    const { densityInitScript, readDensity } = await load(browser);
    runInitScript(browser, densityInitScript);
    expect(readDensity()).toBe(expected);
  });

  it("reads the default before anything set the attribute", async () => {
    const { readDensity } = await load(stubBrowser({ stored: "comfortable" }));
    expect(readDensity()).toBe("compact");
  });

  it("sets the attribute, stores the choice and tells subscribers", async () => {
    const browser = stubBrowser({});
    const { chooseDensity, readDensity, subscribeToDensity } = await load(browser);
    const onChange = vi.fn();
    subscribeToDensity(onChange);
    chooseDensity("comfortable");
    expect(browser.attribute()).toBe("comfortable");
    expect(browser.state.stored).toBe("comfortable");
    expect(readDensity()).toBe("comfortable");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("keeps a choice on the attribute when storage is blocked", async () => {
    const browser = stubBrowser({ blocked: true });
    const { chooseDensity, densityInitScript, readDensity } = await load(browser);
    runInitScript(browser, densityInitScript);
    expect(readDensity()).toBe("compact");
    chooseDensity("comfortable");
    expect(readDensity()).toBe("comfortable");
  });

  it("follows another tab without the init script", async () => {
    const browser = stubBrowser({ stored: "compact" });
    const { readDensity, subscribeToDensity } = await load(browser);
    const onChange = vi.fn();
    subscribeToDensity(onChange);
    browser.otherTabWrites(KEY, "comfortable");
    expect(browser.attribute()).toBe("comfortable");
    expect(readDensity()).toBe("comfortable");
    expect(onChange).toHaveBeenCalledTimes(1);
    browser.otherTabWrites(KEY, "garbage");
    expect(readDensity()).toBe("compact");
  });

  it("follows another tab through the init script and ignores other keys", async () => {
    const browser = stubBrowser({ stored: "compact" });
    const { densityInitScript, readDensity, subscribeToDensity } = await load(browser);
    runInitScript(browser, densityInitScript);
    const onChange = vi.fn();
    const unsubscribe = subscribeToDensity(onChange);
    browser.otherTabWrites("smart-bet-theme", "dark");
    expect(onChange).not.toHaveBeenCalled();
    browser.otherTabWrites(KEY, "comfortable");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(readDensity()).toBe("comfortable");
    unsubscribe();
    browser.otherTabWrites(KEY, "compact");
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

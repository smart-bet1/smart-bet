import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "smart-bet-grid-density";

// A stub window: localStorage that may be blocked, and window events.
function stubWindow(initial: { stored?: string | null; blocked?: boolean }) {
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
  vi.stubGlobal("window", window);
  return {
    state,
    otherTabWrites: (key: string, value: string) => {
      if (key === KEY) state.stored = value;
      window.dispatchEvent({ type: "storage", key } as { type: string });
    },
  };
}

// The page's own choice is module state: each test gets a fresh module.
async function load() {
  vi.resetModules();
  return import("./density.ts");
}

describe("grid density", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [null, "compact"],
    ["comfortable", "comfortable"],
    ["compact", "compact"],
    ["garbage", "compact"],
  ])("stored %s reads as %s", async (stored, expected) => {
    stubWindow({ stored });
    const { readDensity } = await load();
    expect(readDensity()).toBe(expected);
  });

  it("stores a choice and tells subscribers", async () => {
    const browser = stubWindow({});
    const { chooseDensity, readDensity, subscribeToDensity } = await load();
    const onChange = vi.fn();
    subscribeToDensity(onChange);
    chooseDensity("comfortable");
    expect(browser.state.stored).toBe("comfortable");
    expect(readDensity()).toBe("comfortable");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("keeps a choice for this page when storage is blocked", async () => {
    stubWindow({ blocked: true });
    const { chooseDensity, readDensity } = await load();
    expect(readDensity()).toBe("compact");
    chooseDensity("comfortable");
    expect(readDensity()).toBe("comfortable");
  });

  it("follows another tab and ignores other keys", async () => {
    const browser = stubWindow({ stored: "compact" });
    const { readDensity, subscribeToDensity } = await load();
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

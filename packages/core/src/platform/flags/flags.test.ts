import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createFlags, requireFlag } from "./flags.ts";

const list = {
  newBacktestEngine: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
  newProvider: { webVisible: false, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
} as const;

const appWith = (on: boolean) => {
  const flags = createFlags(list, { newBacktestEngine: on });
  return new Hono().get("/backtests", requireFlag(flags, "newBacktestEngine"), (c) =>
    c.json({ ok: true }),
  );
};

describe("requireFlag", () => {
  it("hides the endpoint with the standard error shape while the flag is off", async () => {
    const res = await appWith(false).request("/backtests");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "NOT_FOUND", message: "Not found" });
  });

  it("serves the endpoint while the flag is on", async () => {
    const res = await appWith(true).request("/backtests");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("flag names", () => {
  it("rejects a name that is not in the flag list at compile time", () => {
    const flags = createFlags(list, {});
    // @ts-expect-error a deleted or misspelled flag must not compile
    requireFlag(flags, "newBacktestEngin");
    // @ts-expect-error
    void flags.isOn("removedFlag");
  });
});

describe("createFlags", () => {
  it("treats a flag with no value as off", async () => {
    expect(await createFlags(list, {}).isOn("newProvider")).toBe(false);
  });

  it("exposes only web-visible flags to the web app", async () => {
    const flags = createFlags(list, { newBacktestEngine: true, newProvider: true });
    expect(await flags.webValues()).toEqual({ newBacktestEngine: true });
  });
});

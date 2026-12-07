import { webFlagsSchema } from "@smart-bet/contracts";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createLogger } from "@smart-bet/core/platform/logger";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";

const list = {
  newBacktestEngine: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
  newProvider: { webVisible: false, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
} as const;

const app = createApp({
  flags: createFlags(list, { newBacktestEngine: true, newProvider: true }),
  log: createLogger({ service: "api", level: "silent" }),
  access: { routes: new Hono() },
  entitlements: { routes: new Hono() },
  feedback: { routes: new Hono() },
});

describe("GET /health", () => {
  it("reports that the API is up", async () => {
    const res = await app.request("/health");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });
});

describe("GET /flags", () => {
  it("returns only web-visible flags, in the shared contract shape", async () => {
    const res = await app.request("/flags");

    expect(res.status).toBe(200);
    expect(webFlagsSchema.parse(await res.json())).toEqual({ newBacktestEngine: true });
  });
});

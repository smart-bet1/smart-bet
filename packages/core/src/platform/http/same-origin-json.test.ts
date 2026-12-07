import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { sameOriginJson } from "./same-origin-json.ts";

const WEB = "https://app.example.test";
const app = new Hono().use(sameOriginJson(WEB)).all("/x", (c) => c.text("ok"));

const send = (method: string, headers: Record<string, string> = {}) =>
  app.request("/x", { method, headers });

describe("sameOriginJson", () => {
  it("lets reads through from anywhere", async () => {
    expect((await send("GET", { origin: "https://evil.example" })).status).toBe(200);
  });

  it("lets a JSON write from the web origin through", async () => {
    const res = await send("POST", {
      origin: WEB,
      "content-type": "application/json; charset=utf-8",
    });
    expect(res.status).toBe(200);
  });

  it.each([
    ["another origin", { origin: "https://evil.example", "content-type": "application/json" }],
    ["no origin", { "content-type": "application/json" }],
  ])("refuses a write from %s with 403", async (_name, headers) => {
    expect((await send("POST", headers)).status).toBe(403);
  });

  it("refuses a form body from the web origin with 415", async () => {
    const res = await send("POST", {
      origin: WEB,
      "content-type": "application/x-www-form-urlencoded",
    });
    expect(res.status).toBe(415);
    expect(await res.json()).toMatchObject({ code: "UNSUPPORTED_MEDIA_TYPE" });
  });
});

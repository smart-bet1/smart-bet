import { describe, expect, it } from "vitest";
import { readEntitlements } from "./entitlements.ts";

describe("readEntitlements", () => {
  it("returns the API's decision", async () => {
    const res = Response.json({ features: { data: false } });
    expect(await readEntitlements(res)).toEqual({ features: { data: false } });
  });

  it("treats 401 as signed out", async () => {
    expect(await readEntitlements(new Response(null, { status: 401 }))).toBeNull();
  });

  it("fails on any other error or shape", async () => {
    await expect(readEntitlements(new Response(null, { status: 500 }))).rejects.toThrow(/500/);
    await expect(readEntitlements(Response.json({ features: {} }))).rejects.toThrow();
  });
});

import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({}));
vi.mock("./config.ts", () => ({ webConfig: () => ({}) }));

const { apiHeaders } = await import("./api-client.ts");

const request = { cookie: "s=1", origin: "http://web.test", clientIp: "10.0.0.1", requestId: "r" };

describe("apiHeaders", () => {
  it("passes on cookie, origin, client address and request ID", () => {
    expect(apiHeaders(request, "write")).toEqual({
      cookie: "s=1",
      origin: "http://web.test",
      [FORWARDED_CLIENT_IP_HEADER]: "10.0.0.1",
      "x-request-id": "r",
    });
  });

  it("needs the origin for a write, not for a read", () => {
    const render = { ...request, origin: null };
    expect(apiHeaders(render, "write")).toBeNull();
    expect(apiHeaders(render, "read")).not.toHaveProperty("origin");
    expect(apiHeaders(render, "read")).toMatchObject({ cookie: "s=1" });
  });

  it("refuses without a trusted client address", () => {
    expect(apiHeaders({ ...request, clientIp: null }, "read")).toBeNull();
  });
});

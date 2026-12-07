import { describe, expect, it } from "vitest";
import { resolveClientIp } from "./client-ip.ts";

const headers = (values: Record<string, string>) => new Headers(values);

describe("resolveClientIp", () => {
  it("counts every request as the one local client without a configured source", () => {
    expect(resolveClientIp(headers({ "x-forwarded-for": "198.51.100.1" }), { kind: "local" })).toBe(
      "127.0.0.1",
    );
  });

  it("reads the edge proxy's header and refuses a value that is not an address", () => {
    const source = { kind: "header", name: "x-real-ip" } as const;
    expect(resolveClientIp(headers({ "x-real-ip": " 203.0.113.7 " }), source)).toBe("203.0.113.7");
    expect(resolveClientIp(headers({ "x-real-ip": "evil" }), source)).toBeNull();
    expect(resolveClientIp(headers({}), source)).toBeNull();
  });

  it("takes the address the trusted proxies appended, not what the client sent first", () => {
    const xff = { "x-forwarded-for": "10.0.0.9, 198.51.100.1, 203.0.113.7" };
    expect(resolveClientIp(headers(xff), { kind: "forwardedFor", hops: 1 })).toBe("203.0.113.7");
    expect(resolveClientIp(headers(xff), { kind: "forwardedFor", hops: 2 })).toBe("198.51.100.1");
    expect(resolveClientIp(headers(xff), { kind: "forwardedFor", hops: 4 })).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { parseWebPlatformSettings, type WebPlatformEnv } from "./settings.ts";

const dev = (env: WebPlatformEnv) => parseWebPlatformSettings(env, { production: false });
const prod = (env: WebPlatformEnv) => parseWebPlatformSettings(env, { production: true });
const ip = { CLIENT_IP_HEADER: "x-real-ip" };

describe("parseWebPlatformSettings", () => {
  it("defaults to the local API and one local client outside production", () => {
    expect(dev({})).toEqual({
      ok: true,
      settings: { apiUrl: "http://localhost:3001", clientIp: { kind: "local" } },
    });
  });

  it("requires API_URL in production, an empty value counting as unset", () => {
    expect(prod(ip)).toEqual({ ok: false, issues: ["API_URL: required"] });
    expect(prod({ ...ip, API_URL: "" })).toEqual({ ok: false, issues: ["API_URL: required"] });
  });

  it("requires a trusted client IP source in production", () => {
    expect(prod({ API_URL: "https://api.example.test" })).toEqual({
      ok: false,
      issues: ["CLIENT_IP_HEADER: required in production (or TRUSTED_PROXY_HOPS)"],
    });
  });

  it("reads every variable", () => {
    expect(prod({ API_URL: "https://api.example.test", CLIENT_IP_HEADER: "X-Real-IP" })).toEqual({
      ok: true,
      settings: {
        apiUrl: "https://api.example.test",
        clientIp: { kind: "header", name: "x-real-ip" },
      },
    });
    expect(dev({ TRUSTED_PROXY_HOPS: "2" })).toMatchObject({
      settings: { clientIp: { kind: "forwardedFor", hops: 2 } },
    });
  });

  it.each([
    [{ ...ip, TRUSTED_PROXY_HOPS: "1" }, /not both/],
    [{ TRUSTED_PROXY_HOPS: "0" }, /positive integer/],
    [{ API_URL: "api:3001" }, /API_URL: expected an http\(s\) URL/],
    [{ CLIENT_IP_HEADER: "x-smart-bet-client-ip" }, /expected a header only the edge proxy sets/],
    [{ CLIENT_IP_HEADER: "X-Forwarded-For" }, /expected a header only the edge proxy sets/],
  ])("refuses %j", (env, problem) => {
    const result = dev(env);
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.issues.join("\n")).toMatch(problem);
  });
});

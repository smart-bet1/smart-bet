import { describe, expect, it } from "vitest";
import { parseWebConfig } from "./config.ts";

describe("parseWebConfig", () => {
  it("defaults to the local API outside production", () => {
    expect(parseWebConfig({ NODE_ENV: "development" })).toEqual({
      apiUrl: "http://localhost:3001",
      clientIp: { kind: "local" },
      isDevelopment: true,
    });
  });

  it("requires API_URL in production and names it", () => {
    const ip = { CLIENT_IP_HEADER: "x-real-ip" };
    expect(() => parseWebConfig({ NODE_ENV: "production", ...ip })).toThrow(/API_URL: required/);
    expect(() => parseWebConfig({ NODE_ENV: "production", API_URL: "", ...ip })).toThrow(
      /API_URL: required/,
    );
  });

  it("requires a trusted client IP source in production", () => {
    expect(() =>
      parseWebConfig({ NODE_ENV: "production", API_URL: "https://api.example.test" }),
    ).toThrow(/CLIENT_IP_HEADER: required in production/);
  });

  it("reads the client IP source", () => {
    expect(parseWebConfig({ CLIENT_IP_HEADER: "X-Real-IP" }).clientIp).toEqual({
      kind: "header",
      name: "x-real-ip",
    });
    expect(parseWebConfig({ TRUSTED_PROXY_HOPS: "2" }).clientIp).toEqual({
      kind: "forwardedFor",
      hops: 2,
    });
    expect(() =>
      parseWebConfig({ CLIENT_IP_HEADER: "x-real-ip", TRUSTED_PROXY_HOPS: "1" }),
    ).toThrow(/not both/);
    expect(() => parseWebConfig({ TRUSTED_PROXY_HOPS: "0" })).toThrow(/positive integer/);
  });

  it("rejects a value that is not a URL", () => {
    expect(() => parseWebConfig({ API_URL: "api:3001" })).toThrow(
      /API_URL: expected an http\(s\) URL/,
    );
  });

  it("reads API_URL", () => {
    expect(
      parseWebConfig({
        NODE_ENV: "production",
        API_URL: "https://api.example.test",
        CLIENT_IP_HEADER: "x-real-ip",
      }),
    ).toEqual({
      apiUrl: "https://api.example.test",
      clientIp: { kind: "header", name: "x-real-ip" },
      isDevelopment: false,
    });
  });

  it("is in development unless NODE_ENV is production", () => {
    expect(parseWebConfig({}).isDevelopment).toBe(true);
    expect(parseWebConfig({ NODE_ENV: "test" }).isDevelopment).toBe(true);
  });
});

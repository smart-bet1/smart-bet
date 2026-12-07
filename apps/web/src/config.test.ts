import { describe, expect, it } from "vitest";
import { parseWebConfig } from "./config.ts";

const dev = { NODE_ENV: "development" };

describe("parseWebConfig", () => {
  it("defaults to the local API outside production", () => {
    expect(parseWebConfig({ NODE_ENV: "development" })).toEqual({
      apiUrl: "http://localhost:3001",
      clientIp: { kind: "local" },
      isDevelopment: true,
      appVersion: "unknown",
    });
  });

  it("reads APP_VERSION", () => {
    expect(parseWebConfig({ ...dev, APP_VERSION: "1.2.0+abc1234" }).appVersion).toBe(
      "1.2.0+abc1234",
    );
    expect(() => parseWebConfig({ ...dev, APP_VERSION: "1.2 beta" })).toThrow(/APP_VERSION/);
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
    expect(parseWebConfig({ ...dev, CLIENT_IP_HEADER: "X-Real-IP" }).clientIp).toEqual({
      kind: "header",
      name: "x-real-ip",
    });
    expect(parseWebConfig({ ...dev, TRUSTED_PROXY_HOPS: "2" }).clientIp).toEqual({
      kind: "forwardedFor",
      hops: 2,
    });
    expect(() =>
      parseWebConfig({ ...dev, CLIENT_IP_HEADER: "x-real-ip", TRUSTED_PROXY_HOPS: "1" }),
    ).toThrow(/not both/);
    expect(() => parseWebConfig({ ...dev, TRUSTED_PROXY_HOPS: "0" })).toThrow(/positive integer/);
  });

  it.each(["x-smart-bet-client-ip", "X-Smart-Bet-Client-IP", "x-forwarded-for", "X-Forwarded-For"])(
    "refuses CLIENT_IP_HEADER=%s, a header clients can set",
    (name) => {
      expect(() => parseWebConfig({ ...dev, CLIENT_IP_HEADER: name })).toThrow(
        /CLIENT_IP_HEADER: expected a header only the edge proxy sets/,
      );
    },
  );

  it("rejects a value that is not a URL", () => {
    expect(() => parseWebConfig({ ...dev, API_URL: "api:3001" })).toThrow(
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
      appVersion: "unknown",
    });
  });

  it("is in development only when NODE_ENV says development or test", () => {
    expect(parseWebConfig(dev).isDevelopment).toBe(true);
    expect(parseWebConfig({ NODE_ENV: "test" }).isDevelopment).toBe(true);
  });

  it("treats an unset NODE_ENV as production", () => {
    expect(() => parseWebConfig({})).toThrow(/API_URL: required/);
    expect(() => parseWebConfig({ NODE_ENV: "" })).toThrow(/API_URL: required/);
    expect(
      parseWebConfig({ API_URL: "https://api.example.test", CLIENT_IP_HEADER: "x-real-ip" })
        .isDevelopment,
    ).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { parseAdminConfig } from "./config.ts";

const dev = { NODE_ENV: "development" };
const ip = { CLIENT_IP_HEADER: "x-real-ip" };

describe("parseAdminConfig", () => {
  it("defaults to the local API and one local client outside production", () => {
    expect(parseAdminConfig(dev)).toEqual({
      apiUrl: "http://localhost:3001",
      clientIp: { kind: "local" },
    });
  });

  it("requires API_URL in production and names it", () => {
    expect(() => parseAdminConfig({ NODE_ENV: "production", ...ip })).toThrow(/API_URL: required/);
    expect(() => parseAdminConfig({ NODE_ENV: "production", API_URL: "", ...ip })).toThrow(
      /API_URL: required/,
    );
  });

  it("requires a trusted client IP source in production", () => {
    expect(() =>
      parseAdminConfig({ NODE_ENV: "production", API_URL: "https://api.example.test" }),
    ).toThrow(/CLIENT_IP_HEADER: required in production/);
  });

  it("treats an unset NODE_ENV as production", () => {
    expect(() => parseAdminConfig({})).toThrow(/API_URL: required/);
    expect(() => parseAdminConfig({ NODE_ENV: "" })).toThrow(/API_URL: required/);
    expect(parseAdminConfig({ API_URL: "https://api.example.test", ...ip })).toEqual({
      apiUrl: "https://api.example.test",
      clientIp: { kind: "header", name: "x-real-ip" },
    });
  });

  it("reads the client IP source", () => {
    expect(parseAdminConfig({ ...dev, CLIENT_IP_HEADER: "X-Real-IP" }).clientIp).toEqual({
      kind: "header",
      name: "x-real-ip",
    });
    expect(parseAdminConfig({ ...dev, TRUSTED_PROXY_HOPS: "2" }).clientIp).toEqual({
      kind: "forwardedFor",
      hops: 2,
    });
    expect(() =>
      parseAdminConfig({ ...dev, CLIENT_IP_HEADER: "x-real-ip", TRUSTED_PROXY_HOPS: "1" }),
    ).toThrow(/not both/);
    expect(() => parseAdminConfig({ ...dev, TRUSTED_PROXY_HOPS: "0" })).toThrow(/positive integer/);
  });

  it.each(["x-smart-bet-client-ip", "X-Forwarded-For"])(
    "refuses CLIENT_IP_HEADER=%s, a header clients can set",
    (name) => {
      expect(() => parseAdminConfig({ ...dev, CLIENT_IP_HEADER: name })).toThrow(
        /CLIENT_IP_HEADER: expected a header only the edge proxy sets/,
      );
    },
  );

  it("rejects an API_URL that is not an http(s) URL", () => {
    expect(() => parseAdminConfig({ ...dev, API_URL: "api:3001" })).toThrow(
      /API_URL: expected an http\(s\) URL/,
    );
  });
});

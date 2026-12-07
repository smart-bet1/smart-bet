import { describe, expect, it } from "vitest";
import { parseAdminConfig } from "./config.ts";

// The variables' own rules are tested with parseWebPlatformSettings in packages/web-platform.

const ip = { CLIENT_IP_HEADER: "x-real-ip" };

describe("parseAdminConfig", () => {
  it("defaults to the local API and one local client in development", () => {
    expect(parseAdminConfig({ NODE_ENV: "development" })).toEqual({
      apiUrl: "http://localhost:3001",
      clientIp: { kind: "local" },
    });
  });

  it("treats an unset NODE_ENV as production", () => {
    expect(() => parseAdminConfig({})).toThrow(/Invalid configuration:\n {2}API_URL: required/);
    expect(() => parseAdminConfig({ API_URL: "https://api.example.test" })).toThrow(
      /CLIENT_IP_HEADER: required in production/,
    );
    expect(() => parseAdminConfig({ NODE_ENV: "" })).toThrow(/API_URL: required/);
  });

  it("reads the settings in production", () => {
    expect(parseAdminConfig({ API_URL: "https://api.example.test", ...ip })).toEqual({
      apiUrl: "https://api.example.test",
      clientIp: { kind: "header", name: "x-real-ip" },
    });
  });
});

import { describe, expect, it } from "vitest";
import { parseWebConfig } from "./config.ts";

describe("parseWebConfig", () => {
  it("defaults to the local API outside production", () => {
    expect(parseWebConfig({ NODE_ENV: "development" })).toEqual({
      apiUrl: "http://localhost:3001",
      isDevelopment: true,
    });
  });

  it("requires API_URL in production and names it", () => {
    expect(() => parseWebConfig({ NODE_ENV: "production" })).toThrow(/API_URL: required/);
    expect(() => parseWebConfig({ NODE_ENV: "production", API_URL: "" })).toThrow(
      /API_URL: required/,
    );
  });

  it("rejects a value that is not a URL", () => {
    expect(() => parseWebConfig({ API_URL: "api:3001" })).toThrow(
      /API_URL: expected an http\(s\) URL/,
    );
  });

  it("reads API_URL", () => {
    expect(parseWebConfig({ NODE_ENV: "production", API_URL: "https://api.example.test" })).toEqual(
      { apiUrl: "https://api.example.test", isDevelopment: false },
    );
  });

  it("is in development unless NODE_ENV is production", () => {
    expect(parseWebConfig({}).isDevelopment).toBe(true);
    expect(parseWebConfig({ NODE_ENV: "test" }).isDevelopment).toBe(true);
    expect(
      parseWebConfig({ NODE_ENV: "production", API_URL: "https://api.example.test" }).isDevelopment,
    ).toBe(false);
  });
});

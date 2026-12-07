import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigError, loadConfigOrExit, parseConfig } from "./config.ts";

const list = {
  newBacktestEngine: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
} as const;

const databaseUrl = "postgres://u:p@localhost:5432/db";
// DATABASE_URL is required, so every case sets it unless it tests that variable.
const parse = (env: Record<string, string>) =>
  parseConfig({ DATABASE_URL: databaseUrl, ...env }, list);

describe("parseConfig", () => {
  it("applies defaults when only the required variable is set", () => {
    expect(parse({})).toEqual({
      apiPort: 3001,
      databaseUrl,
      smallSampleThreshold: 10,
      logLevel: "info",
      flags: { newBacktestEngine: false },
    });
  });

  it.each([{}, { DATABASE_URL: "" }])("requires DATABASE_URL (%j)", (env) => {
    expect(() => parseConfig(env, list)).toThrow(
      /DATABASE_URL: required; expected a postgres:\/\/ URL/,
    );
  });

  it("reads every variable", () => {
    expect(
      parse({
        API_PORT: "4000",
        DATABASE_URL: "postgresql://other:secret@db.internal:6543/smartbet",
        SMALL_SAMPLE_THRESHOLD: "30",
        LOG_LEVEL: "debug",
        FLAG_NEW_BACKTEST_ENGINE: "true",
      }),
    ).toEqual({
      apiPort: 4000,
      databaseUrl: "postgresql://other:secret@db.internal:6543/smartbet",
      smallSampleThreshold: 30,
      logLevel: "debug",
      flags: { newBacktestEngine: true },
    });
  });

  it("treats an empty value as unset", () => {
    expect(parse({ API_PORT: "", SMALL_SAMPLE_THRESHOLD: "" })).toMatchObject({
      apiPort: 3001,
      smallSampleThreshold: 10,
    });
  });

  it.each(["abc", "0", "-5", "1.5", "1e3", " 10"])(
    "rejects SMALL_SAMPLE_THRESHOLD=%j and names the variable",
    (value) => {
      expect(() => parse({ SMALL_SAMPLE_THRESHOLD: value })).toThrow(
        /SMALL_SAMPLE_THRESHOLD: expected a positive integer/,
      );
    },
  );

  it("rejects a port above 65535", () => {
    expect(() => parse({ API_PORT: "70000" })).toThrow(/API_PORT: expected at most 65535/);
  });

  it("rejects a DATABASE_URL that is not a postgres URL", () => {
    expect(() => parse({ DATABASE_URL: "mysql://localhost/db" })).toThrow(
      /DATABASE_URL: expected a postgres:\/\/ URL/,
    );
  });

  it.each(["verbose", "INFO", "30"])("rejects LOG_LEVEL=%j and names the variable", (value) => {
    expect(() => parse({ LOG_LEVEL: value })).toThrow(/LOG_LEVEL: expected one of fatal, error/);
  });

  it("rejects a flag value other than true or false", () => {
    expect(() => parse({ FLAG_NEW_BACKTEST_ENGINE: "yes" })).toThrow(
      /FLAG_NEW_BACKTEST_ENGINE: expected "true" or "false"/,
    );
  });

  it("lists every invalid variable at once, without echoing values", () => {
    let message = "";
    try {
      parse({ API_PORT: "x", DATABASE_URL: "secret-not-a-url", FLAG_NEW_BACKTEST_ENGINE: "1" });
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      message = (error as Error).message;
    }
    expect(message).toMatch(/API_PORT/);
    expect(message).toMatch(/DATABASE_URL/);
    expect(message).toMatch(/FLAG_NEW_BACKTEST_ENGINE/);
    expect(message).not.toMatch(/secret-not-a-url/);
  });
});

describe("loadConfigOrExit", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("prints the invalid variable and exits with code 1", () => {
    vi.stubEnv("DATABASE_URL", databaseUrl);
    vi.stubEnv("SMALL_SAMPLE_THRESHOLD", "abc");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const exit = vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });

    expect(() => loadConfigOrExit()).toThrow("exit 1");
    expect(exit).toHaveBeenCalledWith(1);
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/SMALL_SAMPLE_THRESHOLD/));
  });
});

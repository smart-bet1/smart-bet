import { describe, expect, it, vi } from "vitest";
import { ConfigError, loadConfigOrExit, parseAccessConfig, parseConfig } from "./config.ts";

const list = {
  newBacktestEngine: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
} as const;

const databaseUrl = "postgres://u:p@localhost:5432/db";
// DATABASE_URL is required, so every case sets it unless it tests that variable. Cases run as
// development unless they set NODE_ENV: an unset NODE_ENV counts as production.
const parse = (env: Record<string, string>) =>
  parseConfig({ DATABASE_URL: databaseUrl, NODE_ENV: "development", ...env }, list);

const defaultAuth = {
  secret: undefined,
  sessionTtlSeconds: 604_800,
  passwordMinLength: 8,
  resetTokenTtlSeconds: 3_600,
  inviteTtlSeconds: 604_800,
  rateLimit: {
    signIn: { windowSeconds: 10, max: 3 },
    passwordReset: { windowSeconds: 60, max: 3 },
  },
};

const secret = "s".repeat(32);
const production = {
  NODE_ENV: "production",
  WEB_ORIGIN: "https://app.example.com",
  ADMIN_ORIGIN: "https://admin.example.com",
  AUTH_SECRET: secret,
};

describe("parseConfig", () => {
  it("applies defaults when only the required variable is set", () => {
    expect(parse({})).toEqual({
      environment: "development",
      apiPort: 3001,
      databaseUrl,
      smallSampleThreshold: 10,
      dataStaleAfterSeconds: 10_800,
      savedFilterLimit: 50,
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
        DATA_STALE_AFTER_SECONDS: "3600",
        SAVED_FILTER_LIMIT: "20",
        LOG_LEVEL: "debug",
        NODE_ENV: "test",
        FLAG_NEW_BACKTEST_ENGINE: "true",
      }),
    ).toEqual({
      environment: "test",
      apiPort: 4000,
      databaseUrl: "postgresql://other:secret@db.internal:6543/smartbet",
      smallSampleThreshold: 30,
      dataStaleAfterSeconds: 3600,
      savedFilterLimit: 20,
      logLevel: "debug",
      flags: { newBacktestEngine: true },
    });
  });

  it("treats an unset NODE_ENV as production", () => {
    expect(parseConfig({ DATABASE_URL: databaseUrl }, list).environment).toBe("production");
  });

  it("loads in production without any access setting, as the worker does", () => {
    expect(
      parseConfig(
        { DATABASE_URL: databaseUrl, NODE_ENV: "production", FLAG_ACCOUNTS: "true" },
        {
          ...list,
          accounts: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
        },
      ),
    ).toMatchObject({ environment: "production", flags: { accounts: true } });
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

  it.each(["0", "3h", "-1"])(
    "rejects DATA_STALE_AFTER_SECONDS=%j and names the variable",
    (value) => {
      expect(() => parse({ DATA_STALE_AFTER_SECONDS: value })).toThrow(
        /DATA_STALE_AFTER_SECONDS: expected a positive integer/,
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

describe("parseAccessConfig", () => {
  const dev = (env: Record<string, string>) =>
    parseAccessConfig({ NODE_ENV: "development", ...env });

  it("applies defaults outside production", () => {
    expect(dev({})).toEqual({
      webOrigin: "http://localhost:3000",
      adminOrigin: "http://127.0.0.1:3002",
      auth: defaultAuth,
      mail: { transport: "none" },
    });
  });

  it("reads every variable", () => {
    expect(
      dev({
        WEB_ORIGIN: "https://app.example.com/",
        ADMIN_ORIGIN: "https://admin.example.com/",
        AUTH_SECRET: secret,
        AUTH_SESSION_TTL_SECONDS: "3600",
        AUTH_PASSWORD_MIN_LENGTH: "12",
        AUTH_RESET_TOKEN_TTL_SECONDS: "900",
        AUTH_INVITE_TTL_SECONDS: "86400",
        AUTH_RATE_LIMIT_SIGN_IN_WINDOW_SECONDS: "30",
        AUTH_RATE_LIMIT_SIGN_IN_MAX: "5",
        AUTH_RATE_LIMIT_RESET_WINDOW_SECONDS: "120",
        AUTH_RATE_LIMIT_RESET_MAX: "2",
        MAIL_TRANSPORT: "log",
      }),
    ).toEqual({
      webOrigin: "https://app.example.com",
      adminOrigin: "https://admin.example.com",
      auth: {
        secret,
        sessionTtlSeconds: 3600,
        passwordMinLength: 12,
        resetTokenTtlSeconds: 900,
        inviteTtlSeconds: 86400,
        rateLimit: {
          signIn: { windowSeconds: 30, max: 5 },
          passwordReset: { windowSeconds: 120, max: 2 },
        },
      },
      mail: { transport: "log" },
    });
  });

  it("requires the web origin and the auth secret in production", () => {
    expect(() => parseAccessConfig({ NODE_ENV: "production" })).toThrow(
      /WEB_ORIGIN: required in production.*\n {2}ADMIN_ORIGIN: required in production.*\n {2}AUTH_SECRET: required in production/,
    );
    expect(parseAccessConfig(production).webOrigin).toBe("https://app.example.com");
  });

  it("treats an unset NODE_ENV as production", () => {
    expect(() => parseAccessConfig({})).toThrow(/AUTH_SECRET: required in production/);
    const { NODE_ENV: _, ...rest } = production;
    expect(parseAccessConfig(rest).webOrigin).toBe("https://app.example.com");
  });

  it("requires an https web origin in production", () => {
    expect(() =>
      parseAccessConfig({ ...production, WEB_ORIGIN: "http://app.example.com" }),
    ).toThrow(/WEB_ORIGIN: expected https in production/);
  });

  it("requires the admin origin in production, over https, on a host other than web's", () => {
    const { ADMIN_ORIGIN: _, ...withoutAdmin } = production;
    expect(() => parseAccessConfig(withoutAdmin)).toThrow(/ADMIN_ORIGIN: required in production/);
    expect(() =>
      parseAccessConfig({ ...production, ADMIN_ORIGIN: "http://admin.example.com" }),
    ).toThrow(/ADMIN_ORIGIN: expected https in production/);
    expect(() =>
      parseAccessConfig({ ...production, ADMIN_ORIGIN: "https://app.example.com:8443" }),
    ).toThrow(/ADMIN_ORIGIN: expected a host other than WEB_ORIGIN's in production/);
    expect(parseAccessConfig(production).adminOrigin).toBe("https://admin.example.com");
  });

  it.each(["admin.example.com", "https://admin.example.com/path"])(
    "rejects ADMIN_ORIGIN=%j",
    (value) => {
      expect(() => dev({ ADMIN_ORIGIN: value })).toThrow(/ADMIN_ORIGIN: expected/);
    },
  );

  it.each(["production", undefined])(
    "refuses to print emails to the log with NODE_ENV=%s",
    (nodeEnv) => {
      const { NODE_ENV: _, ...rest } = production;
      const env = { ...rest, MAIL_TRANSPORT: "log" };
      expect(() => parseAccessConfig(nodeEnv ? { ...env, NODE_ENV: nodeEnv } : env)).toThrow(
        /MAIL_TRANSPORT: "log" is not allowed in production/,
      );
    },
  );

  it("requires a mail transport while accounts are on, so emails are never dropped", () => {
    expect(() => dev({ FLAG_ACCOUNTS: "true" })).toThrow(
      /MAIL_TRANSPORT: required while FLAG_ACCOUNTS=true/,
    );
  });

  const smtp = {
    MAIL_TRANSPORT: "smtp",
    SMTP_HOST: "postbox.cloud.yandex.net",
    SMTP_PORT: "587",
    SMTP_USER: "key-id",
    SMTP_PASSWORD: "key-secret-value",
    MAIL_FROM: "no-reply@notify.example.com",
  };

  it("reads SMTP settings and the subject prefix, in production too", () => {
    expect(
      parseAccessConfig({
        ...production,
        ...smtp,
        MAIL_SUBJECT_PREFIX: "[DEV]",
        MAIL_FROM_NAME: "Smart Bet",
      }).mail,
    ).toEqual({
      transport: "smtp",
      subjectPrefix: "[DEV]",
      smtp: {
        host: "postbox.cloud.yandex.net",
        port: 587,
        user: "key-id",
        password: "key-secret-value",
        from: "no-reply@notify.example.com",
        fromName: "Smart Bet",
      },
    });
  });

  it("requires every SMTP setting with MAIL_TRANSPORT=smtp", () => {
    expect(() => dev({ MAIL_TRANSPORT: "smtp" })).toThrow(
      /SMTP_HOST: required with MAIL_TRANSPORT=smtp.*\n.*SMTP_PORT.*\n.*SMTP_USER.*\n.*SMTP_PASSWORD.*\n.*MAIL_FROM: required/,
    );
  });

  it("rejects bad SMTP settings without echoing the password", () => {
    const { SMTP_HOST: _, ...withoutHost } = smtp;
    let message = "";
    try {
      dev({
        ...withoutHost,
        SMTP_PORT: "70000",
        MAIL_FROM: "not-an-address",
        MAIL_FROM_NAME: "Smart Bet\r\nBcc: x@example.com",
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/SMTP_HOST: required/);
    expect(message).toMatch(/SMTP_PORT: expected at most 65535/);
    expect(message).toMatch(/MAIL_FROM: expected an email address/);
    expect(message).toMatch(/MAIL_FROM_NAME: expected a name without/);
    expect(message).not.toContain("key-secret-value");
  });

  it.each(["app.example.com", "ftp://app.example.com", "https://app.example.com/path"])(
    "rejects WEB_ORIGIN=%j",
    (value) => {
      expect(() => dev({ WEB_ORIGIN: value })).toThrow(/WEB_ORIGIN: expected/);
    },
  );

  it("rejects a short AUTH_SECRET without echoing it", () => {
    expect(() => dev({ AUTH_SECRET: "too-short" })).toThrow(
      /AUTH_SECRET: expected at least 32 characters/,
    );
    expect(() => dev({ AUTH_SECRET: "too-short" })).not.toThrow(/too-short/);
  });
});

describe("loadConfigOrExit", () => {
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

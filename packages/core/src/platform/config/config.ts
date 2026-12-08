import { type FlagList, type FlagName, flagEnvName, flags } from "@smart-bet/contracts";
import { z } from "zod";

// The only backend code that reads process.env (docs/adr/004-platform-code-and-flag-delivery.md).
// Error messages name the variable but never echo its value: values can be secrets.

type Env = Readonly<Record<string, string | undefined>>;

/** pino's levels, most severe first; "silent" turns logging off. */
export const logLevels = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof logLevels)[number];

const positiveInt = (max = Number.MAX_SAFE_INTEGER) =>
  z
    .string()
    .regex(/^[1-9]\d*$/, "expected a positive integer")
    .transform(Number)
    .pipe(z.number().max(max, `expected at most ${max}`));

const origin = z
  .url({ protocol: /^https?$/, error: "expected an http(s) origin", abort: true })
  .refine((value) => new URL(value).origin === value.replace(/\/$/, ""), {
    error: "expected an origin: scheme, host and port, no path",
  })
  .transform((value) => new URL(value).origin);

// Access module settings (packages/core/src/modules/access). Defaults marked "Better Auth" are
// that library's own defaults; the rest are product decisions recorded in
// https://linear.app/smart-bet/issue/SMA-32.
const authSchema = {
  // Origin of the web app: links in emails point here and Better Auth trusts it for cookies.
  WEB_ORIGIN: origin.optional(),
  // Origin of the admin app: Better Auth trusts it too, and only it may write to /api/admin/*
  // (docs/adr/007-admin-app.md).
  ADMIN_ORIGIN: origin.optional(),
  // Signs session cookies. Required in production; elsewhere a random one per process is used.
  AUTH_SECRET: z.string().min(32, "expected at least 32 characters").optional(),
  AUTH_SESSION_TTL_SECONDS: positiveInt().default(604_800), // Better Auth: 7 days
  AUTH_PASSWORD_MIN_LENGTH: positiveInt(128).default(8), // Better Auth
  AUTH_RESET_TOKEN_TTL_SECONDS: positiveInt().default(3_600), // Better Auth: 1 hour
  AUTH_INVITE_TTL_SECONDS: positiveInt().default(604_800), // 7 days
  AUTH_RATE_LIMIT_SIGN_IN_WINDOW_SECONDS: positiveInt().default(10), // Better Auth
  AUTH_RATE_LIMIT_SIGN_IN_MAX: positiveInt().default(3), // Better Auth
  AUTH_RATE_LIMIT_RESET_WINDOW_SECONDS: positiveInt().default(60), // Better Auth
  AUTH_RATE_LIMIT_RESET_MAX: positiveInt().default(3), // Better Auth
  // "smtp" sends through the provider (docs/adr/009-email-provider.md); "log" prints emails, links
  // included, to the console: development only. Unset means no transport, and sending fails.
  MAIL_TRANSPORT: z.enum(["log", "smtp"], 'expected "log", "smtp" or unset').optional(),
  // Put before every subject, e.g. "[DEV]" on a test stand.
  MAIL_SUBJECT_PREFIX: z.string().max(32, "expected at most 32 characters").optional(),
  // Required with MAIL_TRANSPORT=smtp. SMTP_PASSWORD is a secret.
  SMTP_HOST: z
    .string()
    .regex(/^[\w.-]+$/, "expected a host name")
    .optional(),
  SMTP_PORT: positiveInt(65535).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.email("expected an email address").optional(),
  // Shown as the sender's name, e.g. "Smart Bet". Optional; nodemailer quotes and encodes it.
  MAIL_FROM_NAME: z
    .string()
    .max(64, "expected at most 64 characters")
    .regex(
      /^[^\r\n<>"]*[^\s<>"][^\r\n<>"]*$/,
      "expected a name without quotes, angle brackets or line breaks",
    )
    .optional(),
};

const smtpVariables = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "MAIL_FROM",
] as const;

const DEV_WEB_ORIGIN = "http://localhost:3000";
// Another host, not only another port: cookies are per host, so the two sign-ins stay apart.
const DEV_ADMIN_ORIGIN = "http://127.0.0.1:3002";

// No default: an unset NODE_ENV counts as production, so a forgotten variable can only make the
// checks stricter. `pnpm dev`, Next.js and the test runner set it.
const nodeEnv = z.enum(["development", "test", "production"]).optional();

const baseSchema = z.object({
  API_PORT: positiveInt(65535).default(3001),
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: (issue) =>
      issue.input === undefined
        ? "required; expected a postgres:// URL"
        : "expected a postgres:// URL",
  }),
  // Below this many bets or matches a rate is flagged as a small sample (GLOSSARY, "Small sample").
  // Default 10 is the v1 decision in https://linear.app/smart-bet/issue/SMA-27.
  SMALL_SAMPLE_THRESHOLD: positiveInt().default(10),
  LOG_LEVEL: z.enum(logLevels, `expected one of ${logLevels.join(", ")}`).default("info"),
  NODE_ENV: nodeEnv,
});

const flagValue = z
  .enum(["true", "false"], 'expected "true" or "false"')
  .transform((value) => value === "true")
  .default(false);

export type RateLimitRule = { windowSeconds: number; max: number };

export type AuthConfig = {
  /** Undefined outside production when unset; the access module then uses a random one. */
  secret: string | undefined;
  sessionTtlSeconds: number;
  passwordMinLength: number;
  resetTokenTtlSeconds: number;
  inviteTtlSeconds: number;
  rateLimit: { signIn: RateLimitRule; passwordReset: RateLimitRule };
};

export type Config<N extends string = FlagName> = {
  environment: "development" | "test" | "production";
  apiPort: number;
  databaseUrl: string;
  smallSampleThreshold: number;
  logLevel: LogLevel;
  /** Flag values from env; platform/flags resolves them. */
  flags: Readonly<Record<N, boolean>>;
};

/**
 * Settings of the access module, loaded only by the processes that serve accounts (the api and the
 * operator commands), so the worker never needs the cookie secret.
 */
export type AccessConfig = {
  /** Origin of the web app, e.g. https://app.example.com. */
  webOrigin: string;
  /** Origin of the admin app, e.g. https://admin.example.com; never the web app's host. */
  adminOrigin: string;
  auth: AuthConfig;
  mail: MailConfig;
};

/** How email is sent (platform/mail); SMTP_PASSWORD ends up in `smtp.password`. */
export type MailConfig = {
  /** Put before every subject, e.g. "[DEV]", so mail from a test stand is never mistaken. */
  subjectPrefix?: string | undefined;
} & (
  | { transport: "none" | "log" }
  | {
      transport: "smtp";
      smtp: {
        host: string;
        port: number;
        user: string;
        password: string;
        from: string;
        fromName?: string | undefined;
      };
    }
);

export class ConfigError extends Error {
  override name = "ConfigError";
}

const configError = (issues: readonly z.core.$ZodIssue[]) =>
  new ConfigError(
    `Invalid configuration:\n${issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n")}`,
  );

/** An empty value counts as unset, so `API_PORT=` in .env falls back to the default. */
const withoutEmpty = (env: Env) =>
  Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));

export function parseConfig<L extends FlagList>(env: Env, list: L): Config<keyof L & string> {
  const input = withoutEmpty(env);
  const flagSchema = z.object(
    Object.fromEntries(Object.keys(list).map((name) => [flagEnvName(name), flagValue])),
  );

  const base = baseSchema.safeParse(input);
  const flagValues = flagSchema.safeParse(input);
  if (!base.success || !flagValues.success)
    throw configError([...(base.error?.issues ?? []), ...(flagValues.error?.issues ?? [])]);

  const values = base.data;
  return {
    environment: values.NODE_ENV ?? "production",
    apiPort: values.API_PORT,
    databaseUrl: values.DATABASE_URL,
    smallSampleThreshold: values.SMALL_SAMPLE_THRESHOLD,
    logLevel: values.LOG_LEVEL,
    flags: Object.fromEntries(
      Object.keys(list).map((name) => [name, flagValues.data[flagEnvName(name)] === true]),
    ) as Record<keyof L & string, boolean>,
  };
}

const accessSchema = z.object({ NODE_ENV: nodeEnv, ...authSchema }).superRefine((values, ctx) => {
  if (values.NODE_ENV !== undefined && values.NODE_ENV !== "production") return;
  // Production must say where the web app is and how cookies are signed, must serve cookies
  // over https, and must never print email links (they carry tokens).
  const inProduction = "in production (NODE_ENV=production or unset)";
  for (const name of ["WEB_ORIGIN", "ADMIN_ORIGIN", "AUTH_SECRET"] as const) {
    if (values[name] === undefined)
      ctx.addIssue({ code: "custom", path: [name], message: `required ${inProduction}` });
  }
  for (const name of ["WEB_ORIGIN", "ADMIN_ORIGIN"] as const) {
    if (values[name]?.startsWith("http:"))
      ctx.addIssue({ code: "custom", path: [name], message: `expected https ${inProduction}` });
  }
  // One host would merge the two apps' cookie jars and cancel the origin binding of writes.
  if (
    values.WEB_ORIGIN !== undefined &&
    values.ADMIN_ORIGIN !== undefined &&
    new URL(values.WEB_ORIGIN).hostname === new URL(values.ADMIN_ORIGIN).hostname
  )
    ctx.addIssue({
      code: "custom",
      path: ["ADMIN_ORIGIN"],
      message: `expected a host other than WEB_ORIGIN's ${inProduction}`,
    });
  if (values.MAIL_TRANSPORT === "log")
    ctx.addIssue({
      code: "custom",
      path: ["MAIL_TRANSPORT"],
      message: `"log" is not allowed ${inProduction}`,
    });
});

function mailConfig(values: z.infer<typeof accessSchema>): MailConfig {
  const subjectPrefix = values.MAIL_SUBJECT_PREFIX;
  if (values.MAIL_TRANSPORT !== "smtp")
    return { subjectPrefix, transport: values.MAIL_TRANSPORT ?? "none" };
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM } = values;
  // Unreachable: parseAccessConfig has already required every SMTP variable; this narrows types.
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD || !MAIL_FROM)
    throw new ConfigError("Invalid configuration: incomplete SMTP settings");
  return {
    subjectPrefix,
    transport: "smtp",
    smtp: {
      host: SMTP_HOST,
      port: SMTP_PORT,
      user: SMTP_USER,
      password: SMTP_PASSWORD,
      from: MAIL_FROM,
      fromName: values.MAIL_FROM_NAME,
    },
  };
}

export function parseAccessConfig(env: Env): AccessConfig {
  const input = withoutEmpty(env);
  const result = accessSchema
    .superRefine((values, ctx) => {
      // Accounts send invite and reset emails; without a transport they would be dropped. Reads
      // the env value only: revisit when flag values also come from the database (ADR-004).
      if (input[flagEnvName("accounts")] === "true" && values.MAIL_TRANSPORT === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["MAIL_TRANSPORT"],
          message: `required while ${flagEnvName("accounts")}=true`,
        });
      if (values.MAIL_TRANSPORT === "smtp")
        for (const name of smtpVariables)
          if (values[name] === undefined)
            ctx.addIssue({
              code: "custom",
              path: [name],
              message: "required with MAIL_TRANSPORT=smtp",
            });
    })
    .safeParse(input);
  if (!result.success) throw configError(result.error.issues);
  const values = result.data;
  return {
    webOrigin: values.WEB_ORIGIN ?? DEV_WEB_ORIGIN,
    adminOrigin: values.ADMIN_ORIGIN ?? DEV_ADMIN_ORIGIN,
    auth: {
      secret: values.AUTH_SECRET,
      sessionTtlSeconds: values.AUTH_SESSION_TTL_SECONDS,
      passwordMinLength: values.AUTH_PASSWORD_MIN_LENGTH,
      resetTokenTtlSeconds: values.AUTH_RESET_TOKEN_TTL_SECONDS,
      inviteTtlSeconds: values.AUTH_INVITE_TTL_SECONDS,
      rateLimit: {
        signIn: {
          windowSeconds: values.AUTH_RATE_LIMIT_SIGN_IN_WINDOW_SECONDS,
          max: values.AUTH_RATE_LIMIT_SIGN_IN_MAX,
        },
        passwordReset: {
          windowSeconds: values.AUTH_RATE_LIMIT_RESET_WINDOW_SECONDS,
          max: values.AUTH_RATE_LIMIT_RESET_MAX,
        },
      },
    },
    mail: mailConfig(values),
  };
}

/** For entry points: print what is wrong and exit, instead of a stack trace. */
function orExit<T>(load: () => T): T {
  try {
    return load();
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}

export const loadConfigOrExit = (): Config => orExit(() => parseConfig(process.env, flags));

const oddsIngestionSchema = z
  .object({
    ODDS_INGESTION_PROVIDER: z.enum(["primatips", "odds-history", "sgodds"]).default("primatips"),
    ODDS_INGESTION_ARCHIVE_DATE: z.iso.date().optional(),
  })
  .refine(
    (values) =>
      values.ODDS_INGESTION_PROVIDER === "primatips" || !!values.ODDS_INGESTION_ARCHIVE_DATE,
    { path: ["ODDS_INGESTION_ARCHIVE_DATE"], message: "required for Odds History and Sgodds" },
  );

export function parseOddsIngestionConfig(env: Env) {
  const result = oddsIngestionSchema.safeParse(withoutEmpty(env));
  if (!result.success) throw configError(result.error.issues);
  return {
    provider: result.data.ODDS_INGESTION_PROVIDER,
    archiveDate: result.data.ODDS_INGESTION_ARCHIVE_DATE,
  };
}

export const loadOddsIngestionConfigOrExit = () =>
  orExit(() => parseOddsIngestionConfig(process.env));

/** The api and the operator commands only; the worker does not serve accounts. */
export const loadAccessConfigOrExit = (): AccessConfig =>
  orExit(() => parseAccessConfig(process.env));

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
});

const flagValue = z
  .enum(["true", "false"], 'expected "true" or "false"')
  .transform((value) => value === "true")
  .default(false);

export type Config<N extends string = FlagName> = {
  apiPort: number;
  databaseUrl: string;
  smallSampleThreshold: number;
  logLevel: LogLevel;
  /** Flag values from env; platform/flags resolves them. */
  flags: Readonly<Record<N, boolean>>;
};

export class ConfigError extends Error {
  override name = "ConfigError";
}

export function parseConfig<L extends FlagList>(env: Env, list: L): Config<keyof L & string> {
  // An empty value counts as unset, so `API_PORT=` in .env falls back to the default.
  const input = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));
  const flagSchema = z.object(
    Object.fromEntries(Object.keys(list).map((name) => [flagEnvName(name), flagValue])),
  );

  const base = baseSchema.safeParse(input);
  const flagValues = flagSchema.safeParse(input);
  if (!base.success || !flagValues.success) {
    const issues = [...(base.error?.issues ?? []), ...(flagValues.error?.issues ?? [])];
    const lines = issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
    throw new ConfigError(`Invalid configuration:\n${lines.join("\n")}`);
  }

  const { API_PORT, DATABASE_URL, SMALL_SAMPLE_THRESHOLD, LOG_LEVEL } = base.data;
  return {
    apiPort: API_PORT,
    databaseUrl: DATABASE_URL,
    smallSampleThreshold: SMALL_SAMPLE_THRESHOLD,
    logLevel: LOG_LEVEL,
    flags: Object.fromEntries(
      Object.keys(list).map((name) => [name, flagValues.data[flagEnvName(name)] === true]),
    ) as Record<keyof L & string, boolean>,
  };
}

const loadConfig = (): Config => parseConfig(process.env, flags);

/** For entry points: print what is wrong and exit, instead of a stack trace. */
export function loadConfigOrExit(): Config {
  try {
    return loadConfig();
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}

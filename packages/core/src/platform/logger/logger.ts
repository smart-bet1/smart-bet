import pino from "pino";
import type { LogLevel } from "../config/index.ts";
import { redact, redactString } from "./redact.ts";

export type Logger = pino.Logger;

/** Correlation fields, named the same in every service so one ID finds every line. */
export type LogContext = { requestId?: string; userId?: string; jobId?: string };

export type LoggerOptions = {
  /** Which process writes the line: "api", "worker". */
  service: string;
  level: LogLevel;
  /** Where lines go; stdout unless a test captures them. */
  destination?: pino.DestinationStream;
};

/**
 * One JSON object per line: level label, ISO time, service, message and fields. Log errors as
 * `{ err }`: they are serialised with type, message and stack, causes folded into both.
 */
export function createLogger({ service, level, destination }: LoggerOptions): Logger {
  const options: pino.LoggerOptions = {
    level,
    // Replaces pino's default pid and hostname: log queries filter by service.
    base: { service },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
    // Errors are already plain objects after redact(); the default serializer would rewrite them.
    serializers: { err: (value: unknown) => value },
    hooks: {
      logMethod(args, method) {
        const [first, ...rest] = args as unknown[];
        const merge = first instanceof Error ? { err: first } : first;
        // pino would fill a missing message from err.message after this hook, unredacted.
        if (rest.length === 0 && typeof merge === "object" && merge !== null) {
          const err = (merge as { err?: unknown }).err;
          if (err instanceof Error) rest.push(err.message);
        }
        const safe = [merge, ...rest].map((arg) =>
          typeof arg === "string" ? redactString(arg) : redact(arg),
        );
        method.apply(this, safe as Parameters<pino.LogFn>);
      },
    },
  };
  const logger = destination ? pino(options, destination) : pino(options);
  // pino applies `formatters.bindings` to the root logger only, never to child bindings, so
  // child() redacts them itself. Children inherit this override through their prototype.
  const child = logger.child;
  logger.child = function (this: Logger, bindings, childOptions) {
    return child.call(this, redact(bindings) as pino.Bindings, childOptions);
  } as typeof logger.child;
  return logger;
}

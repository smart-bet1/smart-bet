import pino from "pino";
import type { LogLevel } from "../config/index.ts";
import { redact, redactString } from "./redact.ts";

export type Logger = pino.Logger;

/** Correlation fields, named the same in every service so one ID finds every line. */
export type LogContext = { requestId?: string; userId?: string; jobId?: string };

type LoggerOptions = {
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
        // Keeps a bare error under `err`; redact() turns it into a plain object, and pino then
        // takes a missing message from its (already redacted) message.
        const merge = first instanceof Error ? { err: first } : first;
        const safe = [merge, ...rest].map((arg) =>
          typeof arg === "string" ? redactString(arg) : redact(arg),
        );
        method.apply(this, safe as Parameters<pino.LogFn>);
      },
    },
  };
  const logger = destination ? pino(options, destination) : pino(options);
  // pino applies `formatters.bindings` to the root logger only, never to child() or
  // setBindings() bindings, so both redact them here. Children inherit these through their prototype.
  const { child, setBindings } = logger;
  logger.child = function (this: Logger, bindings, childOptions) {
    return child.call(this, redact(bindings) as pino.Bindings, childOptions);
  } as typeof logger.child;
  logger.setBindings = function (this: Logger, bindings) {
    setBindings.call(this, redact(bindings) as pino.Bindings);
  };
  return logger;
}

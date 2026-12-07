import type { LogLevel } from "../config/index.ts";
import { createLogger, type Logger } from "./logger.ts";

export type CapturedLogs = {
  log: Logger;
  /** The raw lines written, newline-terminated JSON each. */
  lines: () => string[];
  records: () => Record<string, unknown>[];
};

/** For tests: a logger that keeps its lines in memory instead of writing to stdout. */
export function captureLogs(service: string, level: LogLevel = "info"): CapturedLogs {
  const chunks: string[] = [];
  const log = createLogger({
    service,
    level,
    destination: { write: (chunk) => void chunks.push(chunk) },
  });
  const lines = () => chunks.join("").split("\n").filter(Boolean);
  const records = () => lines().map((line) => JSON.parse(line) as Record<string, unknown>);
  return { log, lines, records };
}

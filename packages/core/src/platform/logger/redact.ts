import pino from "pino";

// pino's `redact` option matches fixed paths only (no "any depth", no case folding), so a key
// such as `body.user.Email` or `headers.Authorization` would slip through. Every value that
// reaches a log line is walked here instead: sensitive keys at any depth, plus email addresses
// and URL credentials inside strings (messages, error stacks).

export const CENSOR = "[Redacted]";

// Matched against the key lowercased with "-" and "_" removed, as a substring, so
// `accessToken`, `x-api-key` and `client_secret` are all caught.
const SENSITIVE_KEY_PARTS = [
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "cookie",
  "apikey",
  "credential",
  "privatekey",
  "email",
];

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi;
// scheme://user:password@host: the password part of a connection string.
const URL_CREDENTIALS = /\b([a-z][\w+.-]*:\/\/)[^\s/:@]*:[^\s/@]*@/gi;
const MAX_DEPTH = 10;

export function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, "");
  return SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part));
}

export function redactString(value: string): string {
  return value.replace(URL_CREDENTIALS, `$1${CENSOR}@`).replace(EMAIL, CENSOR);
}

/** Returns a copy of `value` that is safe to log; the input is never mutated. */
export function redact(value: unknown): unknown {
  return walk(value, 0, new WeakSet());
}

function walk(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === "string") return redactString(value);
  if (typeof value !== "object" || value === null) return value;
  if (seen.has(value)) return "[Circular]";
  if (depth >= MAX_DEPTH) return "[Truncated]";
  // An Error's message and stack are not enumerable; pino's serializer makes them plain fields
  // (with `cause` chains) so they can be walked like the rest.
  const source = value instanceof Error ? pino.stdSerializers.err(value) : value;
  // Dates, URLs, Buffers and the like serialise themselves.
  if (!Array.isArray(source) && typeof (source as { toJSON?: unknown }).toJSON === "function") {
    return source;
  }
  seen.add(value);
  const result = Array.isArray(source)
    ? source.map((item) => walk(item, depth + 1, seen))
    : Object.fromEntries(
        Object.entries(source).map(([key, item]) => [
          key,
          isSensitiveKey(key) ? CENSOR : walk(item, depth + 1, seen),
        ]),
      );
  seen.delete(value);
  return result;
}

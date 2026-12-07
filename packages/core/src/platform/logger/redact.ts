import pino from "pino";

// pino's `redact` option matches fixed paths only (no "any depth", no case folding), so a key
// such as `body.user.Email` or `headers.Authorization` would slip through. Every value that
// reaches a log line is walked here instead: sensitive keys at any depth, plus emails, URL
// credentials, Bearer/Basic credentials and sensitive key=value pairs inside strings.

export const CENSOR = "[Redacted]";

// Matched against the key lowercased with "-" and "_" removed. A part matches anywhere in the
// key, so `accessToken`, `x-api-key` and `client_secret` are caught; an exact key matches only
// itself, so `author` and `passage` are kept.
const SENSITIVE_KEY_PARTS = [
  "password",
  "passwd",
  "pwd",
  "passphrase",
  "secret",
  "token",
  "authorization",
  "cookie",
  "session",
  "apikey",
  "credential",
  "privatekey",
  "privkey",
  "clientkey",
  "jwt",
  "bearer",
  "signature",
  "email",
];
const SENSITIVE_KEYS = new Set(["auth", "pass"]);

// Every pattern below runs on untrusted text (paths, payloads), so each one may start only at
// a boundary (a lookbehind or a delimiter) and every open-ended run is capped: no pattern can
// rescan a long run from each position, which made the first version quadratic.

// "%40" is "@" inside a URL-encoded query string. 64 is the RFC 5321 local-part limit.
const EMAIL =
  /(?<![\w.+%-])[\w.+%-]{1,64}(?:@|%40)[\w-]{1,63}(?:\.[\w-]{1,63}){0,8}\.[a-z]{2,24}(?![\w-])/gi;
// scheme://user:password@host: the password part of a connection string.
const URL_CREDENTIALS = /(?<![\w+.-])([a-z][\w+.-]{0,31}:\/\/)[^\s/:@]{0,256}:[^\s/@]{0,256}@/gi;
// An Authorization header value copied into a message.
const AUTH_SCHEME = /(?<![\w-])(Bearer|Basic)\s{1,8}[\w.~+/=-]{1,4096}/gi;
// key=value in a query string (`?token=…&email=…`), a connection string (`Password=…;`), free
// text (`api_key=…`) or a quoted string in inspect output; a quoted value is taken whole.
// JSON-style `"password":"x"` and `password: x` in free text are not covered: log such data as
// fields, where the key rule applies.
const KEY_VALUE =
  /(^|[?&;\s"'(,])([^=&\s;?"']{1,64})=("[^"\n]{0,256}"|'[^'\n]{0,256}'|[^&\s#;"']{0,4096})/g;
const MAX_DEPTH = 10;

export function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, "");
  return (
    SENSITIVE_KEYS.has(normalized) || SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part))
  );
}

export function redactString(value: string): string {
  return value
    .replace(URL_CREDENTIALS, `$1${CENSOR}@`)
    .replace(AUTH_SCHEME, `$1 ${CENSOR}`)
    .replace(KEY_VALUE, (match, before: string, key: string) =>
      isSensitiveKey(decodeKey(key)) ? `${before}${key}=${CENSOR}` : match,
    )
    .replace(EMAIL, CENSOR);
}

function decodeKey(key: string): string {
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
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
  seen.add(value);
  try {
    return walkObject(value, depth, seen);
  } finally {
    seen.delete(value);
  }
}

function walkObject(value: object, depth: number, seen: WeakSet<object>): unknown {
  // An Error's message and stack are not enumerable; pino's serializer makes them plain fields
  // (causes folded in) so they can be walked like the rest.
  if (value instanceof Error) return walkEntries(pino.stdSerializers.err(value), depth, seen);
  // URLs, Dates and DTOs serialise through toJSON; what it returns is what would be logged, so
  // that is what gets walked (a URL's href can hold a password).
  const toJSON = (value as { toJSON?: unknown }).toJSON;
  if (typeof toJSON === "function") {
    let json: unknown;
    try {
      json = toJSON.call(value);
    } catch {
      return "[Unserializable]";
    }
    return json === value ? walkEntries(value, depth, seen) : walk(json, depth + 1, seen);
  }
  if (Array.isArray(value)) return value.map((item) => walk(item, depth + 1, seen));
  return walkEntries(value, depth, seen);
}

function walkEntries(value: object, depth: number, seen: WeakSet<object>) {
  return Object.fromEntries(
    Object.entries(value)
      // JSON drops functions anyway; keeping an own toString would let "%s" print it unredacted.
      .filter(([, item]) => typeof item !== "function")
      .map(([key, item]) => [
        key,
        // A null or missing value carries nothing to hide, and shows the field is unset.
        isSensitiveKey(key) && item !== null && item !== undefined
          ? CENSOR
          : walk(item, depth + 1, seen),
      ]),
  );
}

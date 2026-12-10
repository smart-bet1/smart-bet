// Kept apart from api-calls.ts, which is server-only: a feature's key list and mapping stay
// plain modules that any code may import.

/** The keys every feature gives for the statuses all API calls share. */
export type SharedErrorKey = "signedOut" | "forbidden" | "unavailable" | "unexpected";

export function authErrorKey<K extends string>(
  byCode: Readonly<Record<string, K>>,
  status: number,
  body: unknown,
): K | "tooManyRequests" | "unexpected" {
  if (status === 429) return "tooManyRequests";
  const code = codeOf(body);
  return (code !== undefined && Object.hasOwn(byCode, code) && byCode[code]) || "unexpected";
}

/**
 * A feature's mapping of a non-success answer to a message key: the statuses all API calls
 * share, then the answer's code looked up in the feature's own table. Status 0 means no answer
 * arrived (a network error or a timeout).
 */
export function errorKeyByCode<K extends string>(byCode: Readonly<Record<string, K>>) {
  return (status: number, body: unknown): K | SharedErrorKey => {
    if (status === 0 || status >= 500) return "unavailable";
    if (status === 401) return "signedOut";
    if (status === 403) return "forbidden";
    const code = codeOf(body);
    const known = code === undefined ? undefined : byCode[code];
    if (known) return known;
    // A 404 without a known code: the accounts flag is off, so the API hides the routes.
    if (status === 404) return "unavailable";
    return "unexpected";
  };
}

/** The `code` of an error answer, when it has one. */
const codeOf = (body: unknown): string | undefined =>
  typeof body === "object" && body !== null && "code" in body ? String(body.code) : undefined;

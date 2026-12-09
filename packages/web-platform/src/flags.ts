import { type WebFlags, webFlagsSchema } from "@smart-bet/contracts";
import { notFound } from "next/navigation";

// The frontends learn flag values only from the API's GET /flags; they have no flag env vars
// (docs/adr/004-platform-code-and-flag-delivery.md, "Feature flags end to end").

const TTL_MS = 30_000;
// A hanging API must not hang every flagged page: after this the call counts as failed.
const TIMEOUT_MS = 2_000;

export type FlagReader = { isOn(name: string): Promise<boolean> };

type ReaderDeps = {
  apiUrl: string;
  fetch?: typeof fetch;
  now?: () => number;
  timeout?: (ms: number) => AbortSignal;
};

export function createFlagReader({
  apiUrl,
  fetch: get = fetch,
  now = Date.now,
  timeout = AbortSignal.timeout,
}: ReaderDeps) {
  // A failed load is cached too (values undefined): an unreachable API is asked, and logged, at
  // most once per TTL instead of on every request.
  let cached: { at: number; values: WebFlags | undefined } | undefined;
  // Requests that arrive while GET /flags is in flight share it instead of each calling the API.
  let pending: Promise<WebFlags | undefined> | undefined;
  let failing = false;

  const load = async (): Promise<WebFlags | undefined> => {
    // One ID per API call, not per page: the answer is cached and shared between pages. The API
    // logs it, so a failure printed here can be matched with the API's log lines.
    const requestId = crypto.randomUUID();
    let reason: string;
    try {
      const res = await get(new URL("/flags", apiUrl), {
        cache: "no-store",
        headers: { "x-request-id": requestId },
        signal: timeout(TIMEOUT_MS),
      });
      const parsed = res.ok ? webFlagsSchema.safeParse(await res.json()) : undefined;
      if (parsed?.success) {
        if (failing) console.info(`flags available again (requestId ${requestId})`);
        failing = false;
        return parsed.data;
      }
      reason = parsed ? "malformed answer" : `HTTP ${res.status}`;
    } catch (error) {
      reason = reasonOf(error);
    }
    failing = true;
    // One line, no stack: the reason is enough, and a stack per window would bury other logs.
    console.warn(
      `flags unavailable (${reason}, requestId ${requestId}); every flag counts as off for ${TTL_MS / 1000} s`,
    );
    return undefined;
  };

  return {
    async isOn(name: string) {
      if (!cached || now() - cached.at >= TTL_MS) {
        pending ??= load().finally(() => {
          pending = undefined;
        });
        const values = await pending;
        cached = { at: now(), values };
      }
      return cached.values?.[name] === true;
    },
  } satisfies FlagReader;
}

/** The short cause of a failed call: a system error code such as ECONNREFUSED, which Node's
 * fetch nests in `cause`, else the error's name (e.g. TimeoutError) or message. */
function reasonOf(error: unknown): string {
  for (let e: unknown = error, depth = 0; e instanceof Object && depth < 5; depth++) {
    const { code, cause } = e as { code?: unknown; cause?: unknown };
    if (typeof code === "string") return code;
    e = cause;
  }
  if (!(error instanceof Error)) return String(error);
  return error.name === "Error" ? error.message : error.name;
}

/** Renders "not found" unless the flag is on. */
export async function hideUnlessOn(reader: FlagReader, name: string): Promise<void> {
  if (!(await reader.isOn(name))) notFound();
}

import { type WebFlagName, type WebFlags, webFlagsSchema } from "@smart-bet/contracts";
import type { WebFlagsClient } from "@smart-bet/core/platform/flags";
import { notFound } from "next/navigation";
import { apiClient } from "./api-client.ts";
import { webConfig } from "./config.ts";

// The web app learns flag values only from the API's GET /flags; it has no flag env vars
// (docs/adr/004-platform-code-and-flag-delivery.md, "Feature flags end to end").

const TTL_MS = 30_000;
// A hanging API must not hang every flagged page: after this the call counts as failed.
const TIMEOUT_MS = 2_000;

export type FlagReader = { isOn(name: string): Promise<boolean> };

type ReaderDeps = { apiUrl: string; fetch?: typeof fetch; now?: () => number };

export function createFlagReader({ apiUrl, fetch: get = fetch, now = Date.now }: ReaderDeps) {
  const client = apiClient<WebFlagsClient>(apiUrl, get);
  let cached: { at: number; values: WebFlags } | undefined;
  // Requests that arrive while GET /flags is in flight share it instead of each calling the API.
  let pending: Promise<WebFlags | undefined> | undefined;

  const load = async (): Promise<WebFlags | undefined> => {
    // One ID per API call, not per page: the answer is cached and shared between pages. The API
    // logs it, so a failure printed here can be matched with the API's log lines.
    const requestId = crypto.randomUUID();
    try {
      const res = await client.flags.$get(undefined, {
        headers: { "x-request-id": requestId },
        init: { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) },
      });
      if (!res.ok) throw new Error(`GET /flags answered ${res.status}`);
      // Parsed even though typed: a malformed answer must count as every flag off, not crash.
      return webFlagsSchema.parse(await res.json());
    } catch (error) {
      console.error(`flags unavailable (requestId ${requestId}); every flag counts as off`, error);
      return undefined;
    }
  };

  return {
    async isOn(name: string) {
      if (!cached || now() - cached.at >= TTL_MS) {
        pending ??= load().finally(() => {
          pending = undefined;
        });
        const values = await pending;
        // A failure is not cached, so the next request tries again.
        if (!values) return false;
        cached = { at: now(), values };
      }
      return cached.values[name] === true;
    },
  } satisfies FlagReader;
}

/** Renders "not found" unless the flag is on. */
export async function hideUnlessOn(reader: FlagReader, name: string): Promise<void> {
  if (!(await reader.isOn(name))) notFound();
}

let reader: FlagReader | undefined;

const webFlagReader = (): FlagReader => {
  reader ??= createFlagReader({ apiUrl: webConfig().apiUrl });
  return reader;
};

/** Call at the top of a page or layout that sits behind a flag. */
export function requireWebFlag(name: WebFlagName): Promise<void> {
  return hideUnlessOn(webFlagReader(), name);
}

/** Whether a flag is on, for a part of a page; false when the API cannot say. */
export function isWebFlagOn(name: WebFlagName): Promise<boolean> {
  return webFlagReader().isOn(name);
}

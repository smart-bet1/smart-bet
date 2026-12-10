import { apiReadInit } from "./api-client.ts";
import { type ApiRequest, apiHeaders } from "./api-headers.ts";

// Server side: how every web and admin feature calls the API, with the user's cookie, client
// address and, for writes, the browser's Origin: the API takes cookie-authenticated writes only
// from the app's own origin. Each feature passes in its own mapping of an answer to its message
// keys.

export type Deps = {
  apiUrl: string;
  request: ApiRequest;
  fetch?: typeof fetch;
};

/**
 * The keys the calls report themselves. They join the feature's own keys in every result, so a
 * feature whose result type lacks one fails to type-check where it returns that result.
 */
type CallKey = "signedOut" | "unavailable" | "unexpected";

type Failed<E extends string> = { ok: false; error: E };

/** What the typed client's responses share, whatever their declared bodies. */
export type Answer = { ok: boolean; status: number; json(): Promise<unknown> };

type Schema<T> = { safeParse: (value: unknown) => { success: true; data: T } | { success: false } };

const WRITE_TIMEOUT_MS = 10_000;

/** The calls of one feature; `errorKey` maps a non-success answer (status 0: none) to a key. */
export function apiCalls<E extends string>(errorKey: (status: number, body: unknown) => E) {
  type Fail = Failed<E | CallKey>;

  const failed = <K extends E | CallKey>(error: K): Failed<K> => ({ ok: false, error });

  /** Turns a non-success answer into a message key, logging what the user will not see. */
  async function refusal(res: Answer, call: string, requestId: string): Promise<Fail> {
    const body: unknown = await res.json().catch(() => null);
    const error = errorKey(res.status, body);
    if (error === "unavailable" || error === "unexpected")
      console.error(`${call} answered ${res.status} (requestId ${requestId})`);
    return failed(error);
  }

  /**
   * Sends a call with the headers and request options it needs; no trusted client address or no
   * Origin on a write is a configuration fault, and a thrown network error or timeout counts as
   * no answer.
   */
  async function calling<T extends { ok: true }>(
    call: string,
    request: ApiRequest,
    kind: "read" | "write",
    run: (options: { headers: Record<string, string>; init: RequestInit }) => Promise<T | Fail>,
  ): Promise<T | Fail> {
    if (!request.cookie) return failed("signedOut");
    const headers = apiHeaders(request, kind);
    if (!headers) {
      console.error(
        `${call} not sent: no client address or Origin (requestId ${request.requestId})`,
      );
      return failed("unavailable");
    }
    try {
      const init =
        kind === "read"
          ? apiReadInit()
          : ({
              cache: "no-store",
              signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
            } satisfies RequestInit);
      return await run({ headers, init });
    } catch (error) {
      console.error(`${call} failed (requestId ${request.requestId})`, error);
      return failed(errorKey(0, null));
    }
  }

  /** The answer's body read with the schema; another shape is logged and reported as unexpected. */
  async function readBody<T>(
    res: Answer,
    schema: Schema<T>,
    call: string,
    requestId: string,
  ): Promise<{ ok: true; data: T } | Fail> {
    const parsed = schema.safeParse(await res.json().catch(() => null));
    if (parsed.success) return { ok: true, data: parsed.data };
    console.error(`${call} answered another shape (requestId ${requestId})`);
    return failed("unexpected");
  }

  return { failed, refusal, calling, readBody };
}

import type { ApiError, ApiErrorCode } from "@smart-bet/contracts";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Refusal } from "../errors/index.ts";

type RefusalMatch<S extends ContentfulStatusCode> = (
  error: unknown,
) => { status: S; body: ApiError } | undefined;

/** Match only this refusal class and the problems the route explicitly handles. */
export function onRefusal<P extends string, S extends ContentfulStatusCode>(
  refusal: abstract new (...args: never[]) => Refusal<P>,
  map: Partial<Record<P, { status: S; code: ApiErrorCode }>>,
): RefusalMatch<S> {
  return (error) => {
    if (!(error instanceof refusal) || !Object.hasOwn(map, error.problem)) return;
    const match = map[error.problem];
    if (match) return { status: match.status, body: { code: match.code, message: error.message } };
  };
}

/** Render the first matching refusal, or rethrow the original exception unchanged. */
export function refusalResponse<S extends ContentfulStatusCode[]>(
  c: Pick<Context, "json">,
  error: unknown,
  ...matches: { [I in keyof S]: RefusalMatch<S[I]> }
) {
  const handlers: readonly RefusalMatch<S[number]>[] = matches;
  for (const match of handlers) {
    const refusal = match(error);
    if (refusal) return c.json<ApiError, S[number]>(refusal.body, refusal.status);
  }
  throw error;
}

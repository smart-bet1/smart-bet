import { type DataHealth, dataHealthSchema } from "@smart-bet/contracts";
import type { DataHealthClient } from "@smart-bet/core";
import { errorKeyByCode } from "@smart-bet/web-platform";
import { apiCalls, apiClient, type ApiCallDeps as Deps } from "@smart-bet/web-platform/server";

// Server side: the data health screen's one call, GET /api/admin/data-health.

export type { Deps };

/** Message keys under "DataHealth.errors" in messages/ru.json. */
const dataHealthErrorKeys = ["signedOut", "forbidden", "unavailable", "unexpected"] as const;
export type DataHealthErrorKey = (typeof dataHealthErrorKeys)[number];

export type DataHealthResult =
  | { ok: true; report: DataHealth }
  | { ok: false; error: DataHealthErrorKey };

const sharedErrorKey = errorKeyByCode<DataHealthErrorKey>({});

/** A non-success answer as a message key. Status 0 means no answer arrived. */
export function dataHealthErrorKey(status: number): DataHealthErrorKey {
  // The route answers no codes of its own, so the body is not read.
  return sharedErrorKey(status, null);
}

const { refusal, calling, readBody } = apiCalls(dataHealthErrorKey);

/** GET /api/admin/data-health: data jobs, table counts and the import log. */
export async function getDataHealth(deps: Deps): Promise<DataHealthResult> {
  const call = "GET /api/admin/data-health";
  const { requestId } = deps.request;
  return calling(call, deps.request, "read", async (options): Promise<DataHealthResult> => {
    const res = await apiClient<DataHealthClient>(deps.apiUrl, deps.fetch).api.admin[
      "data-health"
    ].$get({}, options);
    if (res.status !== 200) return refusal(res, call, requestId);
    const body = await readBody(res, dataHealthSchema, call, requestId);
    return body.ok ? { ok: true, report: body.data } : body;
  });
}

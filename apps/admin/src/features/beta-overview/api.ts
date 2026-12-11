import { type BetaOverview, betaOverviewSchema } from "@smart-bet/contracts";
import type { BetaOverviewClient } from "@smart-bet/core";
import { errorKeyByCode } from "@smart-bet/web-platform";
import { type ApiCallDeps, apiCalls, apiClient } from "@smart-bet/web-platform/server";

type ErrorKey = "signedOut" | "forbidden" | "unavailable" | "unexpected";
type Result = { ok: true; data: BetaOverview } | { ok: false; error: ErrorKey };

const { refusal, calling, readBody } = apiCalls(errorKeyByCode<ErrorKey>({}));

export async function getBetaOverview(deps: ApiCallDeps): Promise<Result> {
  const call = "GET /api/admin/beta-overview";
  const { requestId } = deps.request;
  return calling(call, deps.request, "read", async (options): Promise<Result> => {
    const res = await apiClient<BetaOverviewClient>(deps.apiUrl, deps.fetch).api.admin[
      "beta-overview"
    ].$get({}, options);
    if (res.status !== 200) return refusal(res, call, requestId);
    return readBody(res, betaOverviewSchema, call, requestId);
  });
}

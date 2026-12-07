import { feedbackDraftSchema } from "@smart-bet/contracts";
import type { FeedbackClient } from "@smart-bet/core";
import { type ApiRequest, apiHeaders } from "@smart-bet/web-platform";
import { apiClient } from "@smart-bet/web-platform/server";

// Server side: forwards a tester's feedback to the API with their session cookie, client address
// and the browser's Origin: the API takes cookie-authenticated writes only from the web origin.

export type SendResult = { ok: true } | { ok: false; error: SendError };
export type SendError = "invalidText" | "invalidContext" | "signedOut" | "unexpected";

type Deps = {
  apiUrl: string;
  appVersion: string;
  request: ApiRequest;
  fetch?: typeof fetch;
};

const TIMEOUT_MS = 10_000;

const failed = (error: SendError): SendResult => ({ ok: false, error });

export async function postFeedback(draft: unknown, deps: Deps): Promise<SendResult> {
  const parsed = feedbackDraftSchema.safeParse(draft);
  if (!parsed.success)
    return failed(
      parsed.error.issues.some((i) => i.path[0] === "text") ? "invalidText" : "invalidContext",
    );
  if (!deps.request.cookie) return failed("signedOut");
  const headers = apiHeaders(deps.request, "write");
  if (!headers) return failed("unexpected");
  const { requestId } = deps.request;
  try {
    const res = await apiClient<FeedbackClient>(deps.apiUrl, deps.fetch).api.feedback.$post(
      {
        json: {
          ...parsed.data,
          context: { ...parsed.data.context, appVersion: deps.appVersion },
        },
      },
      { headers, init: { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) } },
    );
    // Widened: the contract declares the middleware statuses, but an undeclared 500 can come too.
    const status: number = res.status;
    if (status === 201) return { ok: true };
    if (status === 401) return failed("signedOut");
    // The web server validated the same schema, so a refusal means the context did not pass.
    if (status === 400) return failed("invalidContext");
    console.error(`POST /api/feedback answered ${status} (requestId ${requestId})`);
    return failed("unexpected");
  } catch (error) {
    console.error(`POST /api/feedback failed (requestId ${requestId})`, error);
    return failed("unexpected");
  }
}

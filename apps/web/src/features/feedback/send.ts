import { type FeedbackRequest, feedbackDraftSchema } from "@smart-bet/contracts";

// Server side: forwards a tester's feedback to the API with their session cookie. The browser's
// Origin is passed on because the API accepts cookie-authenticated writes only from the web origin.

export type SendResult = { ok: true } | { ok: false; error: SendError };
export type SendError = "invalid" | "signedOut" | "unexpected";

type Deps = {
  apiUrl: string;
  appVersion: string;
  cookie: string;
  origin: string | null;
  fetch?: typeof fetch;
};

const TIMEOUT_MS = 10_000;

export async function postFeedback(draft: unknown, deps: Deps): Promise<SendResult> {
  const parsed = feedbackDraftSchema.safeParse(draft);
  if (!parsed.success) return { ok: false, error: "invalid" };
  if (!deps.cookie) return { ok: false, error: "signedOut" };
  if (!deps.origin) return { ok: false, error: "unexpected" };
  const body: FeedbackRequest = {
    ...parsed.data,
    context: { ...parsed.data.context, appVersion: deps.appVersion },
  };
  try {
    const res = await (deps.fetch ?? fetch)(new URL("/api/feedback", deps.apiUrl), {
      method: "POST",
      headers: { "content-type": "application/json", cookie: deps.cookie, origin: deps.origin },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 201) return { ok: true };
    if (res.status === 401) return { ok: false, error: "signedOut" };
    if (res.status === 400) return { ok: false, error: "invalid" };
    console.error(`POST /api/feedback answered ${res.status}`);
    return { ok: false, error: "unexpected" };
  } catch (error) {
    console.error("POST /api/feedback failed", error);
    return { ok: false, error: "unexpected" };
  }
}

import {
  type FeedbackPage,
  type FeedbackReport,
  type FeedbackStatus,
  feedbackPageSchema,
  feedbackQuerySchema,
  feedbackReportSchema,
  feedbackStatusRequestSchema,
  feedbackStatusResponseSchema,
} from "@smart-bet/contracts";
import type { FeedbackClient } from "@smart-bet/core";
import { type ApiRequest, apiHeaders } from "@smart-bet/web-platform";
import { apiClient, apiReadInit } from "@smart-bet/web-platform/server";

// Server side: the feedback inbox's calls to /api/admin/feedback, with the admin's cookie, client
// address and, for the status change, the browser's Origin: the API takes admin writes only from
// the admin origin.

export type Deps = {
  apiUrl: string;
  request: ApiRequest;
  fetch?: typeof fetch;
};

/** Message keys under "Feedback.errors" in messages/ru.json. */
export const feedbackErrorKeys = [
  "invalid",
  "signedOut",
  "forbidden",
  "notFound",
  "statusUnchanged",
  "statusConflict",
  "unavailable",
  "unexpected",
] as const;
export type FeedbackErrorKey = (typeof feedbackErrorKeys)[number];

/** The filters and page of the URL, as the admin chose them; all optional. */
export type FeedbackSearch = Partial<Record<"cursor" | "status" | "category", string>>;

export type Failed = { ok: false; error: FeedbackErrorKey };
export type ListResult = { ok: true; page: FeedbackPage } | Failed;
export type ReportResult = { ok: true; report: FeedbackReport } | Failed;
export type StatusResult = { ok: true; status: FeedbackStatus } | Failed;

/** What the typed client's responses share, whatever their declared bodies. */
type Answer = { ok: boolean; status: number; json(): Promise<unknown> };

const WRITE_TIMEOUT_MS = 10_000;

const byCode: Readonly<Record<string, FeedbackErrorKey>> = {
  BAD_REQUEST: "invalid",
  FEEDBACK_NOT_FOUND: "notFound",
  FEEDBACK_STATUS_UNCHANGED: "statusUnchanged",
  FEEDBACK_STATUS_CONFLICT: "statusConflict",
};

/** A non-success answer as a message key. Status 0 means no answer arrived. */
export function feedbackErrorKey(status: number, body: unknown): FeedbackErrorKey {
  if (status === 0 || status >= 500) return "unavailable";
  if (status === 401) return "signedOut";
  if (status === 403) return "forbidden";
  const code =
    typeof body === "object" && body !== null && "code" in body ? String(body.code) : undefined;
  const known = code === undefined ? undefined : byCode[code];
  if (known) return known;
  // A 404 without a known code: the accounts flag is off, so the API hides the routes.
  if (status === 404) return "unavailable";
  return "unexpected";
}

const failed = (error: FeedbackErrorKey): Failed => ({ ok: false, error });

// IDs come from the URL or from the browser as they are, whatever their declared types.
const isId = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);

async function refusal(res: Answer, call: string, requestId: string): Promise<Failed> {
  const body: unknown = await res.json().catch(() => null);
  const error = feedbackErrorKey(res.status, body);
  if (error === "unavailable" || error === "unexpected")
    console.error(`${call} answered ${res.status} (requestId ${requestId})`);
  return failed(error);
}

/**
 * Sends a call with the headers it needs; no trusted client address or no Origin on a write is a
 * configuration fault, and a thrown network error or timeout counts as no answer.
 */
async function calling<T extends { ok: true }>(
  call: string,
  request: ApiRequest,
  kind: "read" | "write",
  run: (headers: Record<string, string>) => Promise<T | Failed>,
): Promise<T | Failed> {
  if (!request.cookie) return failed("signedOut");
  const headers = apiHeaders(request, kind);
  if (!headers) {
    console.error(`${call} not sent: no client address or Origin (requestId ${request.requestId})`);
    return failed("unavailable");
  }
  try {
    return await run(headers);
  } catch (error) {
    console.error(`${call} failed (requestId ${request.requestId})`, error);
    return failed("unavailable");
  }
}

/** The answer's body read with the schema; another shape is logged and reported as unexpected. */
async function readBody<T>(
  res: Answer,
  schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } },
  call: string,
  requestId: string,
): Promise<{ ok: true; data: T } | Failed> {
  const parsed = schema.safeParse(await res.json().catch(() => null));
  if (parsed.success) return { ok: true, data: parsed.data };
  console.error(`${call} answered another shape (requestId ${requestId})`);
  return failed("unexpected");
}

/** GET /api/admin/feedback: one page, newest first, filtered as the search says. */
export async function listFeedback(search: FeedbackSearch, deps: Deps): Promise<ListResult> {
  const call = "GET /api/admin/feedback";
  // A hand-edited URL is refused here, with the same rules the API applies.
  const checked = feedbackQuerySchema.safeParse(search);
  if (!checked.success) return failed("invalid");
  // The raw cursor is sent, not the parsed one (an object); status and category as narrowed.
  const query = { ...search, status: checked.data.status, category: checked.data.category };
  const { requestId } = deps.request;
  return calling(call, deps.request, "read", async (headers): Promise<ListResult> => {
    const res = await apiClient<FeedbackClient>(deps.apiUrl, deps.fetch).api.admin.feedback.$get(
      { query },
      { headers, init: apiReadInit() },
    );
    if (res.status !== 200) return refusal(res, call, requestId);
    const body = await readBody(res, feedbackPageSchema, call, requestId);
    return body.ok ? { ok: true, page: body.data } : body;
  });
}

/** GET /api/admin/feedback/{id}: one report with its context and link. */
export async function getFeedbackReport(id: string, deps: Deps): Promise<ReportResult> {
  if (!isId(id)) return failed("notFound");
  const call = "GET /api/admin/feedback/{id}";
  const { requestId } = deps.request;
  return calling(call, deps.request, "read", async (headers): Promise<ReportResult> => {
    const res = await apiClient<FeedbackClient>(deps.apiUrl, deps.fetch).api.admin.feedback[
      ":id"
    ].$get({ param: { id } }, { headers, init: apiReadInit() });
    if (res.status !== 200) return refusal(res, call, requestId);
    const body = await readBody(res, feedbackReportSchema, call, requestId);
    return body.ok ? { ok: true, report: body.data } : body;
  });
}

/**
 * POST /api/admin/feedback/{id}/status: moves the report from the status the admin saw (`from`)
 * to another; the API refuses it if the report has moved on since.
 */
export async function setFeedbackStatus(
  input: { id: string; from: string; status: string },
  deps: Deps,
): Promise<StatusResult> {
  const checked = feedbackStatusRequestSchema.safeParse({
    from: input.from,
    status: input.status,
  });
  if (!isId(input.id) || !checked.success) return failed("invalid");
  const call = "POST /api/admin/feedback/{id}/status";
  const { requestId } = deps.request;
  return calling(call, deps.request, "write", async (headers): Promise<StatusResult> => {
    const res = await apiClient<FeedbackClient>(deps.apiUrl, deps.fetch).api.admin.feedback[
      ":id"
    ].status.$post(
      { param: { id: input.id }, json: checked.data },
      { headers, init: { cache: "no-store", signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) } },
    );
    if (!res.ok) return refusal(res, call, requestId);
    const body = await readBody(res, feedbackStatusResponseSchema, call, requestId);
    // The change was made; only the answer is unreadable, so the admin is told what was asked.
    return { ok: true, status: body.ok ? body.data.status : checked.data.status };
  });
}

import { type AuditPage, auditPageSchema, auditQuerySchema } from "@smart-bet/contracts";
import type { AccessClient } from "@smart-bet/core";
import { type ApiRequest, apiHeaders } from "@smart-bet/web-platform";
import { apiClient, apiReadInit } from "@smart-bet/web-platform/server";

// Server side: the audit log's one call, GET /api/admin/audit, with the admin's cookie and client
// address. The log is read-only, so there is nothing else to call.

export type Deps = {
  apiUrl: string;
  request: ApiRequest;
  fetch?: typeof fetch;
};

/** Message keys under "Audit.errors" in messages/ru.json. */
export const auditErrorKeys = [
  "invalid",
  "signedOut",
  "forbidden",
  "unavailable",
  "unexpected",
] as const;
export type AuditErrorKey = (typeof auditErrorKeys)[number];

/** The filters and page of the URL, as the admin typed them; all optional. */
export type AuditSearch = Partial<
  Record<"cursor" | "action" | "actor" | "target" | "from" | "to", string>
>;

export type AuditListResult = { ok: true; page: AuditPage } | { ok: false; error: AuditErrorKey };

/** A non-success answer as a message key. Status 0 means no answer arrived. */
export function auditErrorKey(status: number): AuditErrorKey {
  if (status === 0 || status >= 500) return "unavailable";
  if (status === 400) return "invalid";
  if (status === 401) return "signedOut";
  if (status === 403) return "forbidden";
  // The accounts flag is off, so the API hides the route.
  if (status === 404) return "unavailable";
  return "unexpected";
}

const failed = (error: AuditErrorKey): AuditListResult => ({ ok: false, error });

/** GET /api/admin/audit: one page, newest first, filtered as the search says. */
export async function listAudit(search: AuditSearch, deps: Deps): Promise<AuditListResult> {
  const call = "GET /api/admin/audit";
  const { requestId } = deps.request;
  // A hand-edited URL is refused here, with the same rules the API applies.
  const checked = auditQuerySchema.safeParse(search);
  if (!checked.success) return failed("invalid");
  // Sent as typed, apart from the action the check narrowed: the parsed cursor is an object.
  const query = { ...search, action: checked.data.action };
  if (!deps.request.cookie) return failed("signedOut");
  const headers = apiHeaders(deps.request, "read");
  if (!headers) {
    console.error(`${call} not sent: no client address (requestId ${requestId})`);
    return failed("unavailable");
  }
  try {
    const res = await apiClient<AccessClient>(deps.apiUrl, deps.fetch).api.admin.audit.$get(
      { query },
      { headers, init: apiReadInit() },
    );
    if (res.status !== 200) {
      const error = auditErrorKey(res.status);
      if (error === "unavailable" || error === "unexpected")
        console.error(`${call} answered ${res.status} (requestId ${requestId})`);
      return failed(error);
    }
    const parsed = auditPageSchema.safeParse(await res.json().catch(() => null));
    if (parsed.success) return { ok: true, page: parsed.data };
    console.error(`${call} answered another shape (requestId ${requestId})`);
    return failed("unexpected");
  } catch (error) {
    console.error(`${call} failed (requestId ${requestId})`, error);
    return failed("unavailable");
  }
}

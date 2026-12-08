import { type AuditPage, auditPageSchema, auditQuerySchema } from "@smart-bet/contracts";
import type { AccessClient } from "@smart-bet/core";
import { apiClient } from "@smart-bet/web-platform/server";
import { apiCalls, type Deps } from "../../server-api/calls.ts";
import { errorKeyByCode } from "../../server-api/error-keys.ts";

// Server side: the audit log's one call, GET /api/admin/audit. The log is read-only, so there is
// nothing else to call.

export type { Deps };

/** Message keys under "Audit.errors" in messages/ru.json. */
const auditErrorKeys = ["invalid", "signedOut", "forbidden", "unavailable", "unexpected"] as const;
export type AuditErrorKey = (typeof auditErrorKeys)[number];

/** The filters and page of the URL, as the admin typed them; all optional. */
export type AuditSearch = Partial<
  Record<"cursor" | "action" | "actor" | "target" | "from" | "to", string>
>;

export type AuditListResult = { ok: true; page: AuditPage } | { ok: false; error: AuditErrorKey };

const sharedErrorKey = errorKeyByCode<AuditErrorKey>({});

/** A non-success answer as a message key. Status 0 means no answer arrived. */
export function auditErrorKey(status: number): AuditErrorKey {
  if (status === 400) return "invalid";
  // The audit API answers no codes of its own, so the body is not read.
  return sharedErrorKey(status, null);
}

const { failed, refusal, calling, readBody } = apiCalls(auditErrorKey);

/** GET /api/admin/audit: one page, newest first, filtered as the search says. */
export async function listAudit(search: AuditSearch, deps: Deps): Promise<AuditListResult> {
  const call = "GET /api/admin/audit";
  const { requestId } = deps.request;
  // A hand-edited URL is refused here, with the same rules the API applies.
  const checked = auditQuerySchema.safeParse(search);
  if (!checked.success) return failed("invalid");
  // Sent as typed, apart from the action the check narrowed: the parsed cursor is an object.
  const query = { ...search, action: checked.data.action };
  return calling(call, deps.request, "read", async (options): Promise<AuditListResult> => {
    const res = await apiClient<AccessClient>(deps.apiUrl, deps.fetch).api.admin.audit.$get(
      { query },
      options,
    );
    if (res.status !== 200) return refusal(res, call, requestId);
    const body = await readBody(res, auditPageSchema, call, requestId);
    return body.ok ? { ok: true, page: body.data } : body;
  });
}

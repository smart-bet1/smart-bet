import { type AdminMe, adminMeSchema } from "@smart-bet/contracts";
import type { AccessClient } from "@smart-bet/core";
import { apiHeaders } from "@smart-bet/web-platform";
import { apiClient, apiReadInit, apiRequest } from "@smart-bet/web-platform/server";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { adminConfig } from "../../config.ts";

// The admin check (docs/adr/007-admin-app.md, "Sessions"): every admin page asks the API whether
// the signed-in user may use the admin app, and renders nothing else until it says yes. The API
// still checks each /api/admin/* route's own permission.

export type AdminCheck =
  | { kind: "admin"; me: AdminMe }
  | { kind: "signedOut" }
  | { kind: "refused" }
  | { kind: "unavailable" };

const unavailable = (reason: unknown): AdminCheck => {
  console.error("admin check failed; showing sign-in as unavailable", reason);
  return { kind: "unavailable" };
};

/** Asks GET /api/admin/me with the browser's cookie. */
export async function checkAdmin(): Promise<AdminCheck> {
  // Per request, never at build time: a prerendered page would skip the check.
  await connection();
  const { apiUrl, clientIp } = adminConfig();
  const request = await apiRequest(clientIp);
  if (!request.cookie) return { kind: "signedOut" };
  // Without a trusted client address the API cannot be asked: a configuration fault, not a
  // signed-out visitor.
  const headers = apiHeaders(request, "read");
  if (!headers) return unavailable("the configured client IP source gave no address");
  const res = await apiClient<AccessClient>(apiUrl)
    .api.admin.me.$get(undefined, { headers, init: apiReadInit() })
    .catch((error: unknown) => ({ failed: error }));
  if ("failed" in res) return unavailable(res.failed);
  if (res.status === 401) return { kind: "signedOut" };
  if (res.status === 403) return { kind: "refused" };
  if (res.status !== 200) return unavailable(`GET /api/admin/me answered ${res.status}`);
  const parsed = adminMeSchema.safeParse(await res.json().catch(() => null));
  return parsed.success ? { kind: "admin", me: parsed.data } : unavailable(parsed.error);
}

/**
 * Call first in every admin page, before anything else renders: returns the admin, or sends the
 * visitor to sign-in. A signed-in user who is not an admin lands on sign-in with a refusal, where
 * the browser ends that session (a render cannot change cookies).
 */
export const requireAdmin = cache(async (): Promise<AdminMe> => {
  const check = await checkAdmin();
  if (check.kind === "admin") return check.me;
  if (check.kind === "signedOut") redirect("/sign-in");
  // The sign-in page asks the API again before it acts on a refusal.
  redirect(`/sign-in?notice=${check.kind}`);
});

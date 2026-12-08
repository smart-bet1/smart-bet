import {
  accessChangeRequestSchema,
  accessChangeResponseSchema,
  inviteRequestSchema,
  resendInviteRequestSchema,
  type UsersPage,
  usersPageSchema,
} from "@smart-bet/contracts";
import type { AccessClient, EntitlementsClient } from "@smart-bet/core";
import { apiClient } from "@smart-bet/web-platform/server";
import { type Answer, apiCalls, type Deps } from "../../server-api/calls.ts";
import { type UsersErrorKey, usersErrorKey } from "./errors.ts";

// Server side: the users screen's calls to /api/admin/*.

export type { Deps };

export type Failed = { ok: false; error: UsersErrorKey };
export type ListResult = { ok: true; page: UsersPage } | Failed;
/** A write that went through: for an access change, the new last day's stored instant. */
export type WriteResult = { ok: true; accessUntil: string | null } | Failed;

const { failed, refusal, calling, readBody } = apiCalls(usersErrorKey);

// Server action arguments come from the browser as they are, whatever their declared types.
const isId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{1,100}$/.test(id);

/** GET /api/admin/users: one page, newest first, starting after `cursor`. */
export function listUsers(cursor: string | undefined, deps: Deps): Promise<ListResult> {
  const call = "GET /api/admin/users";
  const { requestId } = deps.request;
  return calling(call, deps.request, "read", async (options): Promise<ListResult> => {
    const res = await apiClient<EntitlementsClient>(deps.apiUrl, deps.fetch).api.admin.users.$get(
      { query: cursor === undefined ? {} : { cursor } },
      options,
    );
    if (res.status !== 200) return refusal(res, call, requestId);
    const body = await readBody(res, usersPageSchema, call, requestId);
    return body.ok ? { ok: true, page: body.data } : body;
  });
}

/** A write whose 2xx answer is taken as done; an access change reads its answer instead. */
async function written(res: Answer, call: string, requestId: string): Promise<WriteResult> {
  if (!res.ok) return refusal(res, call, requestId);
  return { ok: true, accessUntil: null };
}

/** POST /api/admin/invites: invites an address with its last day of access (`YYYY-MM-DD`). */
export async function invite(
  input: { email: string; accessUntil: string },
  deps: Deps,
): Promise<WriteResult> {
  if (!inviteRequestSchema.safeParse(input).success) return failed("invalid");
  const call = "POST /api/admin/invites";
  return calling(call, deps.request, "write", async (options) => {
    const res = await apiClient<AccessClient>(deps.apiUrl, deps.fetch).api.admin.invites.$post(
      { json: { email: input.email, accessUntil: input.accessUntil } },
      options,
    );
    return written(res, call, deps.request.requestId);
  });
}

/** POST /api/admin/invites/{id}/resend: a new link, and a new last day of access. */
export async function resendInvite(
  input: { id: string; accessUntil: string },
  deps: Deps,
): Promise<WriteResult> {
  if (
    !isId(input.id) ||
    !resendInviteRequestSchema.safeParse({ accessUntil: input.accessUntil }).success
  )
    return failed("invalid");
  const call = "POST /api/admin/invites/{id}/resend";
  return calling(call, deps.request, "write", async (options) => {
    const res = await apiClient<AccessClient>(deps.apiUrl, deps.fetch).api.admin.invites[
      ":id"
    ].resend.$post({ param: { id: input.id }, json: { accessUntil: input.accessUntil } }, options);
    return written(res, call, deps.request.requestId);
  });
}

/** POST /api/admin/users/{id}/access: a new last day (`{ until }`) or the end now (`{ end }`). */
export async function changeAccess(
  input: { id: string; change: { until: string } | { end: true } },
  deps: Deps,
): Promise<WriteResult> {
  if (!isId(input.id) || !accessChangeRequestSchema.safeParse(input.change).success)
    return failed("invalid");
  const call = "POST /api/admin/users/{id}/access";
  const { requestId } = deps.request;
  return calling(call, deps.request, "write", async (options): Promise<WriteResult> => {
    const res = await apiClient<EntitlementsClient>(deps.apiUrl, deps.fetch).api.admin.users[
      ":id"
    ].access.$post({ param: { id: input.id }, json: input.change }, options);
    if (!res.ok) return refusal(res, call, requestId);
    const body = await readBody(res, accessChangeResponseSchema, call, requestId);
    // The change was made; only the answer is unreadable, so the admin is told it went through.
    return { ok: true, accessUntil: body.ok ? body.data.accessUntil : null };
  });
}

/**
 * POST /api/admin/users/{id}/block or /unblock. Neither takes a body, but the API accepts admin
 * writes only as JSON, so the type is set anyway.
 */
export async function setBlocked(
  input: { id: string; blocked: boolean },
  deps: Deps,
): Promise<WriteResult> {
  if (!isId(input.id)) return failed("invalid");
  const call = `POST /api/admin/users/{id}/${input.blocked ? "block" : "unblock"}`;
  return calling(call, deps.request, "write", async ({ headers, init }) => {
    const user = apiClient<AccessClient>(deps.apiUrl, deps.fetch).api.admin.users[":id"];
    const options = { headers: { ...headers, "content-type": "application/json" }, init };
    const param = { param: { id: input.id } };
    const res = input.blocked
      ? await user.block.$post(param, options)
      : await user.unblock.$post(param, options);
    return written(res, call, deps.request.requestId);
  });
}

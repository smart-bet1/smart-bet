import {
  accessChangeRequestSchema,
  accessChangeResponseSchema,
  inviteRequestSchema,
  resendInviteRequestSchema,
  type UsersPage,
  usersPageSchema,
} from "@smart-bet/contracts";
import type { AccessClient, EntitlementsClient } from "@smart-bet/core";
import { type ApiRequest, apiHeaders } from "@smart-bet/web-platform";
import { apiClient, apiReadInit } from "@smart-bet/web-platform/server";
import { type UsersErrorKey, usersErrorKey } from "./errors.ts";

// Server side: the users screen's calls to /api/admin/*, with the admin's cookie, client address
// and, for writes, the browser's Origin: the API takes admin writes only from the admin origin.

export type Deps = {
  apiUrl: string;
  request: ApiRequest;
  fetch?: typeof fetch;
};

export type Failed = { ok: false; error: UsersErrorKey };
export type ListResult = { ok: true; page: UsersPage } | Failed;
/** A write that went through: for an access change, the new last day's stored instant. */
export type WriteResult = { ok: true; accessUntil: string | null } | Failed;

/** What the typed client's responses share, whatever their declared bodies. */
type Answer = { ok: boolean; status: number; json(): Promise<unknown> };

const WRITE_TIMEOUT_MS = 10_000;

const failed = (error: UsersErrorKey): Failed => ({ ok: false, error });

// Server action arguments come from the browser as they are, whatever their declared types.
const isId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{1,100}$/.test(id);

const writeInit = () =>
  ({ cache: "no-store", signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) }) satisfies RequestInit;

/** Turns a non-success answer into a message key, logging what the admin will not see. */
async function refusal(res: Answer, call: string, requestId: string): Promise<Failed> {
  const body: unknown = await res.json().catch(() => null);
  const error = usersErrorKey(res.status, body);
  if (error === "unavailable" || error === "unexpected")
    console.error(`${call} answered ${res.status} (requestId ${requestId})`);
  return failed(error);
}

/**
 * No trusted client address, or no Origin on a write: a configuration fault, not something the
 * admin did, so it is logged and reported like an API that cannot be reached.
 */
function configFault(call: string, requestId: string): Failed {
  console.error(`${call} not sent: no client address or Origin (requestId ${requestId})`);
  return failed("unavailable");
}

/** Runs a call to the API; a thrown network error or timeout counts as no answer. */
async function calling<T extends { ok: boolean }>(
  call: string,
  requestId: string,
  run: () => Promise<T | Failed>,
): Promise<T | Failed> {
  try {
    return await run();
  } catch (error) {
    console.error(`${call} failed (requestId ${requestId})`, error);
    return failed(usersErrorKey(0, null));
  }
}

/** GET /api/admin/users: one page, newest first, starting after `cursor`. */
export function listUsers(cursor: string | undefined, deps: Deps): Promise<ListResult> {
  const call = "GET /api/admin/users";
  if (!deps.request.cookie) return Promise.resolve(failed("signedOut"));
  const headers = apiHeaders(deps.request, "read");
  if (!headers) return Promise.resolve(configFault(call, deps.request.requestId));
  return calling(call, deps.request.requestId, async (): Promise<ListResult> => {
    const res = await apiClient<EntitlementsClient>(deps.apiUrl, deps.fetch).api.admin.users.$get(
      { query: cursor === undefined ? {} : { cursor } },
      { headers, init: apiReadInit() },
    );
    if (res.status !== 200) return refusal(res, call, deps.request.requestId);
    const parsed = usersPageSchema.safeParse(await res.json().catch(() => null));
    if (parsed.success) return { ok: true, page: parsed.data };
    console.error(`${call} answered another shape (requestId ${deps.request.requestId})`);
    return failed("unexpected");
  });
}

/** Headers for a write, or why it cannot be sent. */
function writeHeaders(
  call: string,
  request: ApiRequest,
): { ok: true; headers: Record<string, string> } | Failed {
  if (!request.cookie) return failed("signedOut");
  const headers = apiHeaders(request, "write");
  return headers ? { ok: true, headers } : configFault(call, request.requestId);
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
  const prepared = writeHeaders(call, deps.request);
  if (!prepared.ok) return prepared;
  const { headers } = prepared;
  return calling(call, deps.request.requestId, async () => {
    const res = await apiClient<AccessClient>(deps.apiUrl, deps.fetch).api.admin.invites.$post(
      { json: { email: input.email, accessUntil: input.accessUntil } },
      { headers, init: writeInit() },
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
  const prepared = writeHeaders(call, deps.request);
  if (!prepared.ok) return prepared;
  const { headers } = prepared;
  return calling(call, deps.request.requestId, async () => {
    const res = await apiClient<AccessClient>(deps.apiUrl, deps.fetch).api.admin.invites[
      ":id"
    ].resend.$post(
      { param: { id: input.id }, json: { accessUntil: input.accessUntil } },
      { headers, init: writeInit() },
    );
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
  const prepared = writeHeaders(call, deps.request);
  if (!prepared.ok) return prepared;
  const { headers } = prepared;
  const { requestId } = deps.request;
  return calling(call, requestId, async (): Promise<WriteResult> => {
    const res = await apiClient<EntitlementsClient>(deps.apiUrl, deps.fetch).api.admin.users[
      ":id"
    ].access.$post({ param: { id: input.id }, json: input.change }, { headers, init: writeInit() });
    if (!res.ok) return refusal(res, call, requestId);
    const parsed = accessChangeResponseSchema.safeParse(await res.json().catch(() => null));
    if (parsed.success) return { ok: true, accessUntil: parsed.data.accessUntil };
    // The change was made; only the answer is unreadable, so the admin is told it went through.
    console.error(`${call} answered another shape (requestId ${requestId})`);
    return { ok: true, accessUntil: null };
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
  const prepared = writeHeaders(call, deps.request);
  if (!prepared.ok) return prepared;
  const headers = { ...prepared.headers, "content-type": "application/json" };
  return calling(call, deps.request.requestId, async () => {
    const user = apiClient<AccessClient>(deps.apiUrl, deps.fetch).api.admin.users[":id"];
    const options = { headers, init: writeInit() };
    const param = { param: { id: input.id } };
    const res = input.blocked
      ? await user.block.$post(param, options)
      : await user.unblock.$post(param, options);
    return written(res, call, deps.request.requestId);
  });
}

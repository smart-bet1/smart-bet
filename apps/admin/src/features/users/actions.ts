"use server";

import { apiRequest } from "@smart-bet/web-platform/server";
import { adminConfig } from "../../config.ts";
import { changeAccess, type Deps, invite, resendInvite, setBlocked } from "./api.ts";
import { type Outcome, outcomeOf } from "./flow.ts";

// Server actions, not proxy routes: the browser posts to the admin app, which Next checks for a
// same-origin request, and the admin server calls the API with the admin's cookie and Origin.
// The API checks each route's own permission, so the actions need no admin check of their own.
// The email of a row is only echoed back in the result, never sent to the API.

const deps = async (): Promise<Deps> => {
  const { apiUrl, clientIp } = adminConfig();
  return { apiUrl, request: await apiRequest(clientIp) };
};

export async function inviteUser(email: string, lastDay: string): Promise<Outcome> {
  return outcomeOf("invite", email, await invite({ email, accessUntil: lastDay }, await deps()));
}

export async function resendUserInvite(
  id: string,
  email: string,
  lastDay: string,
): Promise<Outcome> {
  const result = await resendInvite({ id, accessUntil: lastDay }, await deps());
  return outcomeOf("resend", email, result);
}

export async function setLastDay(id: string, email: string, lastDay: string): Promise<Outcome> {
  const result = await changeAccess({ id, change: { until: lastDay } }, await deps());
  return outcomeOf("setLastDay", email, result);
}

export async function endAccess(id: string, email: string): Promise<Outcome> {
  const result = await changeAccess({ id, change: { end: true } }, await deps());
  return outcomeOf("endAccess", email, result);
}

export async function blockUser(id: string, email: string): Promise<Outcome> {
  return outcomeOf("block", email, await setBlocked({ id, blocked: true }, await deps()));
}

export async function unblockUser(id: string, email: string): Promise<Outcome> {
  return outcomeOf("unblock", email, await setBlocked({ id, blocked: false }, await deps()));
}

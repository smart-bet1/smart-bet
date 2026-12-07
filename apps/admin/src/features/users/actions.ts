"use server";

import { apiRequest } from "@smart-bet/web-platform/server";
import { adminConfig } from "../../config.ts";
import { changeAccess, type Deps, invite, resendInvite, type WriteResult } from "./api.ts";

// Server actions, not proxy routes: the browser posts to the admin app, which Next checks for a
// same-origin request, and the admin server calls the API with the admin's cookie and Origin.
// The API checks each route's own permission, so the actions need no admin check of their own.

const deps = async (): Promise<Deps> => {
  const { apiUrl, clientIp } = adminConfig();
  return { apiUrl, request: await apiRequest(clientIp) };
};

export async function inviteUser(email: string, lastDay: string): Promise<WriteResult> {
  return invite({ email, accessUntil: lastDay }, await deps());
}

export async function resendUserInvite(id: string, lastDay: string): Promise<WriteResult> {
  return resendInvite({ id, accessUntil: lastDay }, await deps());
}

export async function setLastDay(id: string, lastDay: string): Promise<WriteResult> {
  return changeAccess({ id, change: { until: lastDay } }, await deps());
}

export async function endAccess(id: string): Promise<WriteResult> {
  return changeAccess({ id, change: { end: true } }, await deps());
}

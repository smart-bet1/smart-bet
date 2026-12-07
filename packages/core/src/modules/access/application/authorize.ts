import { hasPermission, type Permission } from "../domain/permissions.ts";
import type { SessionUser } from "./ports.ts";

export type Authorization =
  | { ok: true; user: SessionUser }
  | { ok: false; reason: "unauthenticated" | "forbidden" };

/** Deny by default: no session or no permission means no access. */
export const authorize = (user: SessionUser | null, permission: Permission): Authorization => {
  if (!user) return { ok: false, reason: "unauthenticated" };
  if (!hasPermission(user.role, permission)) return { ok: false, reason: "forbidden" };
  return { ok: true, user };
};

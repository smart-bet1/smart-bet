import { type EntitlementsResponse, entitlementsSchema } from "@smart-bet/contracts";

// The API decides what a user may use (entitlements module); web only reads the answer of
// GET /api/me/entitlements to choose which screen to show.

/** The part of a fetch or typed-client response this reads. */
type Answer = Pick<Response, "ok" | "status" | "json">;

/** Null when signed out; throws on any other failure rather than guess either way. */
export async function readEntitlements(res: Answer): Promise<EntitlementsResponse | null> {
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET /api/me/entitlements answered ${res.status}`);
  return entitlementsSchema.parse(await res.json());
}

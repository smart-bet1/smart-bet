import { type EntitlementsResponse, entitlementsSchema } from "@smart-bet/contracts";

// The API decides what a user may use (entitlements module); web only reads the answer of
// GET /api/me/entitlements to choose which screen to show.

export const ENTITLEMENTS_PATH = "/api/me/entitlements";

/** Null when signed out; throws on any other failure rather than guess either way. */
export async function readEntitlements(res: Response): Promise<EntitlementsResponse | null> {
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET ${ENTITLEMENTS_PATH} answered ${res.status}`);
  return entitlementsSchema.parse(await res.json());
}

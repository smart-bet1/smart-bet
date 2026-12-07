import { z } from "zod";

// Per-user access (packages/core/src/modules/entitlements). Shared with web, which only shows what
// the API decided.

/**
 * What a user may use. v1 has one feature: the product's data, open until the user's access date.
 * Plans will add features here.
 */
export const features = ["data"] as const;
export type Feature = (typeof features)[number];

const DAY_MS = 86_400_000;

/**
 * An access date as an admin enters it, `YYYY-MM-DD`: access lasts through the end of that day in
 * UTC. It becomes the first moment without access, the start of the next UTC day.
 */
export const accessUntilDateSchema = z.iso
  .date({ error: "expected a date as YYYY-MM-DD" })
  .transform((date) => new Date(Date.parse(`${date}T00:00:00.000Z`) + DAY_MS));

/**
 * The last day with access, `YYYY-MM-DD` in UTC, of a stored access-until instant: that instant
 * minus one day (docs/adr/006-access-expiry-and-entitlements.md). The inverse of
 * accessUntilDateSchema for the instants it produces.
 */
export const lastDayWithAccess = (accessUntil: string): string => {
  const instant = Date.parse(accessUntil);
  if (Number.isNaN(instant)) throw new TypeError(`Expected an ISO instant, got "${accessUntil}"`);
  return new Date(instant - DAY_MS).toISOString().slice(0, 10);
};

/** Response of GET /api/me/entitlements: which features the signed-in user may use now. */
export const entitlementsSchema = z.object({
  features: z.record(z.enum(features), z.boolean()),
});
export type EntitlementsResponse = z.infer<typeof entitlementsSchema>;

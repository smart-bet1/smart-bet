import { z } from "zod";

// The admin app (docs/adr/007-admin-app.md). Shared with apps/admin, which shows a page only after
// the API confirmed that the signed-in user may use it.

/** Response of GET /api/admin/me: the signed-in admin, as far as authorization is concerned. */
export const adminMeSchema = z.object({
  id: z.string(),
  role: z.string(),
  /** Every permission the user's role grants; the API checks each route's own anyway. */
  permissions: z.array(z.string()),
});
export type AdminMe = z.infer<typeof adminMeSchema>;

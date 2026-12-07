import { z } from "zod";
import { accessUntilDateSchema } from "./entitlements.ts";

// Invites to the closed beta (docs/adr/005-accounts-and-sessions.md, "Invites").

/** Body of POST /api/admin/invites: who to invite and their last day with access. */
export const inviteRequestSchema = z.object({
  email: z.email(),
  accessUntil: accessUntilDateSchema,
});
export type InviteRequest = z.input<typeof inviteRequestSchema>;

/** Response of POST /api/admin/invites. The token only travels in the invite mail. */
export const inviteResponseSchema = z.object({
  id: z.string(),
  email: z.email(),
  expiresAt: z.iso.datetime(),
  /** The first instant without access; null for a role whose access never ends. */
  accessUntil: z.iso.datetime().nullable(),
});
export type InviteResponse = z.infer<typeof inviteResponseSchema>;

/**
 * Body of POST /api/admin/invites/{id}/resend: the invitee's last day with access, which replaces
 * the one the invite carried.
 */
export const resendInviteRequestSchema = z.object({ accessUntil: accessUntilDateSchema });
export type ResendInviteRequest = z.input<typeof resendInviteRequestSchema>;

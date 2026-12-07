import type { BetterAuthPlugin } from "better-auth";

// Declares the invite and audit tables to Better Auth, so its transaction-bound adapter can write
// them in the same transaction as the account. The Prisma schema still owns the tables.
export const inviteSchema = {
  invite: {
    fields: {
      email: { type: "string", required: true },
      role: { type: "string", required: true },
      tokenHash: { type: "string", required: true, unique: true },
      expiresAt: { type: "date", required: true },
      createdAt: { type: "date", required: false },
      createdById: { type: "string", required: false },
      usedAt: { type: "date", required: false },
    },
  },
  auditRecord: {
    fields: {
      at: { type: "date", required: false },
      actorId: { type: "string", required: false },
      action: { type: "string", required: true },
      targetType: { type: "string", required: true },
      targetId: { type: "string", required: true },
      before: { type: "json", required: false },
      after: { type: "json", required: false },
    },
  },
} satisfies BetterAuthPlugin["schema"];

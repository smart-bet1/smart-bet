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
      accessUntil: { type: "date", required: false },
    },
  },
  auditRecord: {
    fields: {
      at: { type: "date", required: false },
      actorId: { type: "string", required: false },
      action: { type: "string", required: true },
      targetType: { type: "string", required: true },
      targetId: { type: "string", required: true },
      // Declared "string", not "json": Better Auth's Prisma adapter does not report JSON support,
      // so it would store a "json" object as a JSON string. Prisma writes the object to jsonb.
      before: { type: "string", required: false },
      after: { type: "string", required: false },
    },
  },
} satisfies BetterAuthPlugin["schema"];

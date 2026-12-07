import { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { AuditEntry, InviteStore } from "../application/ports.ts";

const auditData = (entry: AuditEntry) => ({
  actorId: entry.actorId,
  action: entry.action,
  targetType: entry.targetType,
  targetId: entry.targetId,
  // A plain null would mean the JSON value null; DbNull leaves the column empty.
  before: entry.before ?? Prisma.DbNull,
  after: entry.after ?? Prisma.DbNull,
});

export const createPrismaInviteStore = (db: Db): InviteStore => ({
  create: async (invite, audit) => {
    await db.$transaction([
      db.invite.create({
        data: {
          id: invite.id,
          email: invite.email,
          role: invite.role,
          tokenHash: invite.tokenHash,
          expiresAt: invite.expiresAt,
          createdById: invite.createdById,
        },
      }),
      db.auditRecord.create({ data: auditData(audit) }),
    ]);
  },

  findByTokenHash: async (tokenHash) =>
    db.invite.findUnique({
      where: { tokenHash },
      select: { id: true, email: true, role: true, expiresAt: true, usedAt: true },
    }),

  markUsed: async (id, at, audit) =>
    db.$transaction(async (tx) => {
      // The usedAt condition makes the claim atomic: of two concurrent requests, one updates.
      const { count } = await tx.invite.updateMany({
        where: { id, usedAt: null },
        data: { usedAt: at },
      });
      if (count === 0) return false;
      await tx.auditRecord.create({ data: auditData(audit) });
      return true;
    }),
});

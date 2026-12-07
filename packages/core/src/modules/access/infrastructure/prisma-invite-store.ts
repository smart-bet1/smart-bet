import { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { AuditEntry, InviteStore } from "../application/ports.ts";
import { normalizeEmail } from "../domain/invite.ts";

const auditData = (entry: AuditEntry) => ({
  actorId: entry.actorId,
  action: entry.action,
  targetType: entry.targetType,
  targetId: entry.targetId,
  // A plain null would mean the JSON value null; DbNull leaves the column empty.
  before: entry.before ?? Prisma.DbNull,
  after: entry.after ?? Prisma.DbNull,
});

const inviteFields = {
  id: true,
  email: true,
  role: true,
  expiresAt: true,
  usedAt: true,
  accessUntil: true,
} as const;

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
          accessUntil: invite.accessUntil,
        },
      }),
      db.auditRecord.create({ data: auditData(audit) }),
    ]);
  },

  findByTokenHash: async (tokenHash) =>
    db.invite.findUnique({ where: { tokenHash }, select: inviteFields }),

  findById: async (id) => db.invite.findUnique({ where: { id }, select: inviteFields }),

  reissue: (id, next, audit) =>
    db.$transaction(async (tx) => {
      // The usedAt condition makes a sign-up that used the invite meanwhile win over the resend.
      const { count } = await tx.invite.updateMany({
        where: { id, usedAt: null },
        data: { tokenHash: next.tokenHash, expiresAt: next.expiresAt },
      });
      if (count !== 1) return false;
      await tx.auditRecord.create({ data: auditData(audit) });
      return true;
    }),
});

export const createPrismaAccountLookup =
  (db: Db) =>
  async (email: string): Promise<boolean> =>
    (await db.user.count({ where: { email: normalizeEmail(email) } })) > 0;

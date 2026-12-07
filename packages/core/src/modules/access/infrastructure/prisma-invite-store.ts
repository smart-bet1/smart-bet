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
  create: (invite, audit, now) =>
    db.$transaction(async (tx) => {
      // Two invites to one address at once would each miss the other's row and both stay usable.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invite:${invite.email}`}))`;
      const older = await tx.invite.findMany({
        where: { email: invite.email, usedAt: null },
        select: { id: true },
      });
      const revokedIds = older.map(({ id }) => id);
      // A revoked invite is marked used: its link stops working and it leaves the users list.
      // Its account-less "use" is told apart by the new invite's audit record.
      await tx.invite.updateMany({
        where: { id: { in: revokedIds }, usedAt: null },
        data: { usedAt: now },
      });
      await tx.invite.create({
        data: {
          id: invite.id,
          email: invite.email,
          role: invite.role,
          tokenHash: invite.tokenHash,
          expiresAt: invite.expiresAt,
          createdById: invite.createdById,
          accessUntil: invite.accessUntil,
        },
      });
      await tx.auditRecord.create({ data: auditData(audit(revokedIds)) });
      return revokedIds;
    }),

  findByTokenHash: async (tokenHash) =>
    db.invite.findUnique({ where: { tokenHash }, select: inviteFields }),

  findById: async (id) => db.invite.findUnique({ where: { id }, select: inviteFields }),

  reissue: (id, next, audit) =>
    db.$transaction(async (tx) => {
      // The usedAt condition makes a sign-up that used the invite meanwhile win over the resend.
      const { count } = await tx.invite.updateMany({
        where: { id, usedAt: null },
        data: next,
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

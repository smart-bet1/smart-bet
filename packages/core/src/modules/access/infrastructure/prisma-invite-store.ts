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

/** First key of the advisory lock that serializes invites to one address (the second hashes it). */
const INVITE_LOCK = 4201;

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
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${INVITE_LOCK}::int, hashtext(${invite.email}))`;
      // A revoked invite is marked used: its link stops working and it leaves the users list. Its
      // invite.revoked audit record tells it apart from a real use.
      const revoked = await tx.$queryRaw<{ id: string }[]>`
        UPDATE invite SET used_at = ${now}
        WHERE email = ${invite.email} AND used_at IS NULL
        RETURNING id::text AS id`;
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
      await tx.auditRecord.createMany({
        data: audit(revoked.map(({ id }) => id)).map(auditData),
      });
    }),

  newestUnusedId: async (email) =>
    (
      await db.invite.findFirst({
        where: { email, usedAt: null },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true },
      })
    )?.id ?? null,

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

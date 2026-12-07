import type { Db } from "../../../platform/db/index.ts";
import type { EntitlementStore } from "../application/ports.ts";

const holderFields = { id: true, role: true, accessUntil: true } as const;

export const createPrismaEntitlementStore = (db: Db): EntitlementStore => ({
  accessUntilOf: async (userId) =>
    (await db.user.findUnique({ where: { id: userId }, select: { accessUntil: true } }))
      ?.accessUntil ?? null,

  findByEmail: (email) => db.user.findUnique({ where: { email }, select: holderFields }),

  findById: (id) => db.user.findUnique({ where: { id }, select: holderFields }),

  changeAccessUntil: (userId, before, after, audit) =>
    db.$transaction(async (tx) => {
      // Matching the date read earlier makes a concurrent change lose instead of being overwritten
      // with an audit record whose "before" is wrong.
      const { count } = await tx.user.updateMany({
        where: { id: userId, accessUntil: before },
        data: { accessUntil: after },
      });
      if (count !== 1) return false;
      await tx.auditRecord.create({ data: audit });
      return true;
    }),
});

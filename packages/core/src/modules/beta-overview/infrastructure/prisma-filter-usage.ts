import type { Db } from "../../../platform/db/index.ts";
import { hasPermission, roles } from "../../access/index.ts";

const betaRoles = roles.filter((role) => !hasPermission(role, "admin.access"));

export const createPrismaFilterUsage = (db: Db) => ({
  record: async (accountId: string, at: Date) => {
    await db.$executeRaw`
      INSERT INTO baza_filter_usage (account_id, last_applied_at) VALUES (${accountId}, ${at})
      ON CONFLICT (account_id) DO UPDATE SET last_applied_at = EXCLUDED.last_applied_at
      WHERE baza_filter_usage.last_applied_at < EXCLUDED.last_applied_at`;
  },
  count: (from: Date, now: Date) =>
    db.bazaFilterUsage.count({
      where: { lastAppliedAt: { gte: from, lte: now }, account: { role: { in: betaRoles } } },
    }),
});

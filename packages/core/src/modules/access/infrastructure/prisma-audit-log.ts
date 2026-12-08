import { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { AuditListing, AuditLog, AuditValues } from "../application/ports.ts";

type Row = Omit<AuditListing, "before" | "after"> & { before: unknown; after: unknown };

const isScalar = (value: unknown) =>
  value === null || ["string", "number", "boolean"].includes(typeof value);

// Every writer stores flat JSON (AuditValues); anything else means the code is behind the data.
function flatValues(value: unknown, id: string): AuditValues | null {
  if (value === null) return null;
  if (typeof value === "object" && !Array.isArray(value) && Object.values(value).every(isScalar))
    return value as AuditValues;
  throw new Error(`Audit record ${id} holds values that are not flat JSON`);
}

/** Reads the append-only audit log; it has no write, update or delete on purpose. */
export const createPrismaAuditLog = (db: Db): AuditLog => ({
  list: async ({ filter, cursor, limit }) => {
    const conditions: Prisma.Sql[] = [];
    if (filter.action !== undefined) conditions.push(Prisma.sql`a.action = ${filter.action}`);
    if (filter.actor) {
      // Resolve the email first: with an OR over a subquery, or an array built from one at run
      // time, the planner cannot see the IDs and does not use the actor_id index.
      const byEmail = await db.user.findMany({
        where: { email: filter.actor.email },
        select: { id: true },
      });
      const actorIds = [filter.actor.id, ...byEmail.map((user) => user.id)];
      conditions.push(Prisma.sql`a.actor_id = ANY(${actorIds}::text[])`);
    }
    if (filter.target)
      conditions.push(Prisma.sql`(a.target_id = ${filter.target.id}
        OR (a.target_type = 'user' AND a.target_id IN (
          SELECT u.id FROM "user" u WHERE u.email = ${filter.target.email}))
        OR (a.target_type = 'invite' AND a.target_id IN (
          SELECT i.id::text FROM invite i WHERE i.email = ${filter.target.email})))`);
    if (filter.from) conditions.push(Prisma.sql`a.at >= ${filter.from}::timestamptz`);
    if (filter.until) conditions.push(Prisma.sql`a.at < ${filter.until}::timestamptz`);
    if (cursor)
      conditions.push(Prisma.sql`(a.at, a.id) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)`);
    const where =
      conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}` : Prisma.empty;
    // Actor and target are plain IDs, not foreign keys: an email is shown while its row exists.
    const rows = await db.$queryRaw<Row[]>`
      SELECT a.id::text AS id, a.at, a.actor_id AS "actorId", actor.email AS "actorEmail",
             a.action, a.target_type AS "targetType", a.target_id AS "targetId",
             COALESCE(target_user.email, target_invite.email) AS "targetEmail",
             a.before, a.after
      FROM audit_record a
      LEFT JOIN "user" actor ON actor.id = a.actor_id
      LEFT JOIN "user" target_user ON a.target_type = 'user' AND target_user.id = a.target_id
      LEFT JOIN invite target_invite
        ON a.target_type = 'invite' AND target_invite.id::text = a.target_id
      ${where}
      ORDER BY a.at DESC, a.id DESC
      LIMIT ${limit}`;
    return rows.map((row) => ({
      ...row,
      before: flatValues(row.before, row.id),
      after: flatValues(row.after, row.id),
    }));
  },
});

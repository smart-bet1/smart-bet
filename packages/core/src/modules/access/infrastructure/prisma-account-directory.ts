import { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { AccountDirectory, AccountEntry } from "../application/ports.ts";
import { isRole } from "../domain/permissions.ts";

type Row = Omit<AccountEntry, "role"> & { role: string };

// Accounts and unused invites whose address has no account, as one list for keyset pagination:
// ordered by (created_at, id) descending, both tables' IDs compared as text in the "C" collation,
// so the order does not depend on the database's locale. A user's inviter is the creator of the
// latest invite used for their address.
const entries = Prisma.sql`
  SELECT 'user' AS kind, u.id COLLATE "C" AS id, u.email, u.role::text AS role, u.access_until AS "accessUntil",
         inviter.email AS "invitedBy", u.created_at AS "createdAt"
  FROM "user" u
  LEFT JOIN LATERAL (
    SELECT i.created_by_id FROM invite i
    WHERE i.email = u.email AND i.used_at IS NOT NULL
    ORDER BY i.used_at DESC LIMIT 1
  ) used ON true
  LEFT JOIN "user" inviter ON inviter.id = used.created_by_id
  UNION ALL
  SELECT 'invite', i.id::text COLLATE "C", i.email, i.role::text, i.access_until, inviter.email, i.created_at
  FROM invite i
  LEFT JOIN "user" inviter ON inviter.id = i.created_by_id
  WHERE i.used_at IS NULL AND NOT EXISTS (SELECT 1 FROM "user" u WHERE u.email = i.email)`;

export const createPrismaAccountDirectory = (db: Db): AccountDirectory => ({
  list: async ({ cursor, limit }) => {
    const after = cursor
      ? Prisma.sql`WHERE ("createdAt", id) < (${cursor.createdAt}::timestamptz, ${cursor.id})`
      : Prisma.empty;
    const rows = await db.$queryRaw<Row[]>`
      SELECT * FROM (${entries}) entries ${after}
      ORDER BY "createdAt" DESC, id DESC
      LIMIT ${limit}`;
    // The role column is the database enum, so every row has a known role.
    return rows.flatMap((row) => (isRole(row.role) ? [{ ...row, role: row.role }] : []));
  },
});

import { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type {
  AccountCursor,
  AccountDirectory,
  AccountEntry,
  BlockStore,
  SignInGate,
} from "../application/ports.ts";
import { isRole } from "../domain/permissions.ts";

type Row = Omit<AccountEntry, "kind" | "role" | "expiresAt"> & {
  kind: AccountEntry["kind"];
  role: string;
  expiresAt: Date | null;
};

const unusedInviteWithoutAccount = Prisma.sql`i.used_at IS NULL
  -- OFFSET 0 keeps the directory's check per row rather than scanning every invite.
  AND NOT EXISTS (SELECT 1 FROM "user" u WHERE u.email = i.email OFFSET 0)`;

const pendingInvite = Prisma.sql`${unusedInviteWithoutAccount}
  AND NOT EXISTS (
    SELECT 1 FROM invite newer
    WHERE newer.email = i.email AND newer.used_at IS NULL
      AND (newer.created_at, newer.id::text COLLATE "C") > (i.created_at, i.id::text COLLATE "C")
  )`;

// Accounts, and the newest unused invite of each address that has no account, as one list for
// keyset pagination: ordered by (created_at, id) descending, both tables' IDs compared as text in
// the "C" collation, so the order does not depend on the database's locale. Each branch applies
// the cursor and the limit itself, on its (created_at DESC, id DESC) index, so a page reads at
// most twice the limit.
// A user's inviter is the creator of the invite most recently marked used for their address: no
// invite is issued to an address that has an account, and a revoked invite is marked used before
// its replacement exists, so that is the invite the account was created with.
const entries = (cursor: AccountCursor | undefined, limit: number) => {
  const after = (createdAt: Prisma.Sql, id: Prisma.Sql) =>
    cursor
      ? Prisma.sql`AND (${createdAt}, ${id}) < (${cursor.createdAt}::timestamptz, ${cursor.id})`
      : Prisma.empty;
  return Prisma.sql`
  (SELECT 'user' AS kind, u.id, u.email, u.role::text AS role,
          u.access_until AS "accessUntil", inviter.email AS "invitedBy",
          NULL::timestamptz AS "expiresAt", u.created_at AS "createdAt",
          u.blocked_at AS "blockedAt", u.last_sign_in_at AS "lastSignInAt"
   FROM (
     SELECT * FROM "user" u
     WHERE true ${after(Prisma.sql`u.created_at`, Prisma.sql`u.id COLLATE "C"`)}
     ORDER BY u.created_at DESC, u.id COLLATE "C" DESC
     LIMIT ${limit}
   ) u
   LEFT JOIN LATERAL (
     SELECT i.created_by_id FROM invite i
     WHERE i.email = u.email AND i.used_at IS NOT NULL
     ORDER BY i.used_at DESC, i.created_at DESC LIMIT 1
   ) used ON true
   LEFT JOIN "user" inviter ON inviter.id = used.created_by_id)
  UNION ALL
  (SELECT 'invite', i.id::text, i.email, i.role::text, i.access_until, inviter.email,
          i.expires_at, i.created_at, NULL::timestamptz, NULL::timestamptz
   FROM invite i
   LEFT JOIN "user" inviter ON inviter.id = i.created_by_id
   WHERE ${pendingInvite}
     ${after(Prisma.sql`i.created_at`, Prisma.sql`i.id::text COLLATE "C"`)}
   -- A UUID orders like its text in the "C" collation, and this order matches the index.
   ORDER BY i.created_at DESC, i.id DESC
   LIMIT ${limit})`;
};

export const createPrismaAccountCounts = (db: Db) => ({
  signedIn: (from: Date, now: Date) =>
    db.user.count({ where: { role: { not: "admin" }, lastSignInAt: { gte: from, lte: now } } }),
  pendingInvites: async (now: Date) => {
    const [row] = await db.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) FROM invite i
      WHERE ${unusedInviteWithoutAccount} AND i.expires_at > ${now}`;
    if (!row) throw new Error("Missing invite count");
    return Number(row.count);
  },
});

export const createPrismaAccountDirectory = (db: Db): AccountDirectory => ({
  list: async ({ cursor, limit }) => {
    const rows = await db.$queryRaw<Row[]>`
      SELECT * FROM (${entries(cursor, limit)}) entries
      ORDER BY "createdAt" DESC, id COLLATE "C" DESC
      LIMIT ${limit}`;
    return rows.map((row): AccountEntry => {
      // The column is the database's role enum: an unknown value means the code is behind it.
      if (!isRole(row.role)) throw new Error(`Unknown role in the database: ${row.role}`);
      const entry = { ...row, role: row.role };
      if (row.kind === "user") return { ...entry, kind: "user", expiresAt: null };
      // expires_at is NOT NULL on invites.
      if (!row.expiresAt) throw new Error(`Invite ${row.id} has no expiry`);
      return { ...entry, kind: "invite", expiresAt: row.expiresAt };
    });
  },
});

export const createPrismaBlockStore = (db: Db): BlockStore => ({
  findById: (id) =>
    db.user.findUnique({ where: { id }, select: { id: true, role: true, blockedAt: true } }),

  setBlocked: (id, blockedAt, audit) =>
    db.$transaction(async (tx) => {
      // Matching the state read earlier makes a concurrent block or unblock lose instead of
      // writing an audit record whose "before" is wrong. The update comes before the session
      // delete: its row lock is what a sign-in's share-locked check waits for (SignInGate).
      const { count } = await tx.user.updateMany({
        where: { id, blockedAt: blockedAt ? null : { not: null } },
        data: { blockedAt },
      });
      if (count !== 1) return false;
      // Sign-in is refused from now on; ending the sessions stops the ones already open.
      if (blockedAt) await tx.session.deleteMany({ where: { userId: id } });
      await tx.auditRecord.create({
        data: {
          ...audit,
          before: audit.before ?? Prisma.DbNull,
          after: audit.after ?? Prisma.DbNull,
        },
      });
      return true;
    }),
});

export const createPrismaSignInGate = (db: Db): SignInGate => ({
  isBlocked: async (userId, { waitForBlock }) => {
    const lock = waitForBlock ? Prisma.sql`FOR SHARE` : Prisma.empty;
    const rows = await db.$queryRaw<{ blocked: boolean }[]>`
      SELECT blocked_at IS NOT NULL AS blocked FROM "user" WHERE id = ${userId} ${lock}`;
    return rows[0]?.blocked ?? false;
  },
});

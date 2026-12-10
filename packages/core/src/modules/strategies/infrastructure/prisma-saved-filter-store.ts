import { savedFilterStateSchema } from "@smart-bet/contracts";
import type { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { SavedFilterStore, StoredFilter } from "../application/ports.ts";

const fields = {
  id: true,
  ownerId: true,
  name: true,
  mode: true,
  state: true,
  createdAt: true,
  updatedAt: true,
} as const;

/** First key of the advisory lock that serializes one owner's saves (the second hashes the owner). */
const SAVED_FILTER_LOCK = 4202;

type Row = Prisma.SavedFilterGetPayload<{ select: typeof fields }>;

// Every writer stores a state the contract accepts; anything else means the code is behind the
// data, e.g. a state version this code does not read.
function filterOf(row: Row): StoredFilter {
  const state = savedFilterStateSchema.safeParse(row.state);
  if (!state.success) throw new Error(`Saved filter ${row.id} holds a state this code cannot read`);
  return { ...row, state: state.data };
}

export const createPrismaSavedFilterStore = (db: Db): SavedFilterStore => ({
  create: (filter, limit) =>
    db.$transaction(async (tx) => {
      // One owner's saves wait for each other, so two at once cannot both pass the count.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SAVED_FILTER_LOCK}::int, hashtext(${filter.ownerId}))`;
      if ((await tx.savedFilter.count({ where: { ownerId: filter.ownerId } })) >= limit)
        return null;
      const row = await tx.savedFilter.create({ data: filter, select: fields });
      return filterOf(row);
    }),

  list: async ({ ownerId, cursor, limit }) => {
    const rows = await db.savedFilter.findMany({
      where: {
        ownerId,
        ...(cursor
          ? {
              // Redundant with OR, but an index condition: without it the scan starts at the top.
              createdAt: { lte: cursor.createdAt },
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      select: fields,
    });
    return rows.map(filterOf);
  },

  rename: async (ownerId, id, name) => {
    const [row] = await db.savedFilter.updateManyAndReturn({
      where: { id, ownerId },
      data: { name },
      select: fields,
    });
    return row ? filterOf(row) : null;
  },

  remove: async (ownerId, id) =>
    (await db.savedFilter.deleteMany({ where: { id, ownerId } })).count > 0,
});

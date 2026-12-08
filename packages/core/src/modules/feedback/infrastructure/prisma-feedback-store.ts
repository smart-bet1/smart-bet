import { feedbackThemes } from "@smart-bet/contracts";
import type { Prisma } from "../../../generated/prisma/client.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { FeedbackListing, FeedbackStore } from "../application/ports.ts";

const fields = {
  id: true,
  authorId: true,
  text: true,
  category: true,
  status: true,
  url: true,
  filters: true,
  theme: true,
  appVersion: true,
  truncated: true,
  clientTime: true,
  createdAt: true,
} as const;

type Row = Prisma.FeedbackGetPayload<{ select: typeof fields }>;

// Every writer stores the filter state as a JSON object; anything else means the code is behind
// the data.
function filtersOf(row: Row): FeedbackListing["filters"] {
  const { filters } = row;
  if (typeof filters === "object" && filters !== null && !Array.isArray(filters))
    return filters as FeedbackListing["filters"];
  throw new Error(`Feedback ${row.id} holds a filter state that is not a JSON object`);
}

function themeOf(row: Row): FeedbackListing["theme"] {
  const theme = feedbackThemes.find((known) => known === row.theme);
  if (!theme) throw new Error(`Feedback ${row.id} holds an unknown theme`);
  return theme;
}

/** The rows with their authors' current emails: the author is a plain ID, not a foreign key. */
async function withAuthors(db: Db, rows: Row[]): Promise<FeedbackListing[]> {
  const authors = await db.user.findMany({
    where: { id: { in: [...new Set(rows.map((row) => row.authorId))] } },
    select: { id: true, email: true },
  });
  const emails = new Map(authors.map((author) => [author.id, author.email]));
  return rows.map((row) => ({
    ...row,
    filters: filtersOf(row),
    theme: themeOf(row),
    authorEmail: emails.get(row.authorId) ?? null,
  }));
}

export const createPrismaFeedbackStore = (db: Db): FeedbackStore => ({
  create: (feedback) => db.feedback.create({ data: feedback, select: { id: true } }),

  list: async ({ filter, cursor, limit }) => {
    const rows = await db.feedback.findMany({
      where: {
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.category
          ? { category: filter.category === "none" ? null : filter.category }
          : {}),
        ...(cursor
          ? {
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
    return withAuthors(db, rows);
  },

  findById: async (id) => {
    const row = await db.feedback.findUnique({ where: { id }, select: fields });
    return row ? ((await withAuthors(db, [row]))[0] ?? null) : null;
  },

  setStatus: (id, before, after, audit) =>
    db.$transaction(async (tx) => {
      // Matching the status read earlier makes a concurrent change lose instead of writing an
      // audit record whose "before" is wrong.
      const { count } = await tx.feedback.updateMany({
        where: { id, status: before },
        data: { status: after },
      });
      if (count !== 1) return false;
      await tx.auditRecord.create({ data: audit });
      return true;
    }),
});

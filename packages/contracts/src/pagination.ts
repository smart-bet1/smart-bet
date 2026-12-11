import { z } from "zod";

const instantPattern = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/;

/** Last row encoded as `<ISO instant>_<id>`; `idPattern` is an unanchored, flagless fragment. */
export function keysetCursor({ idPattern }: { idPattern: RegExp }) {
  return z
    .string()
    .regex(new RegExp(`^${instantPattern.source}_${idPattern.source}$`), "expected a cursor")
    .transform((cursor) => {
      const split = cursor.indexOf("_");
      return { createdAt: new Date(cursor.slice(0, split)), id: cursor.slice(split + 1) };
    })
    .refine(({ createdAt }) => !Number.isNaN(createdAt.getTime()), "expected a cursor");
}

export const formatKeysetCursor = (instant: string, id: string): string => `${instant}_${id}`;

/** Keep the handler's default out of the query schema: an omitted limit still parses as absent. */
export function pageQuery<Cursor extends z.ZodType, Default extends number>({
  cursor,
  max,
  default: defaultLimit,
}: {
  cursor: Cursor;
  max: number;
  default: Default;
}) {
  return {
    defaultLimit,
    schema: z.object({
      cursor: cursor.optional(),
      limit: z.coerce.number().int().min(1).max(max).optional(),
    }),
  };
}

/** Each list keeps its own collection name in the public response. */
export const pageOf = <Shape extends z.ZodRawShape>(items: Shape) =>
  z.object({ ...items, nextCursor: z.string().nullable() });

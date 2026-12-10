import { z } from "zod";

/**
 * `<createdAt ISO instant>_<id>` of the last item of a page, for lists newest first by createdAt,
 * then id: the next page starts after it.
 */
export const createdAtCursorSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/,
    "expected a cursor",
  )
  .transform((cursor) => {
    const split = cursor.indexOf("_");
    return { createdAt: new Date(cursor.slice(0, split)), id: cursor.slice(split + 1) };
  })
  .refine(({ createdAt }) => !Number.isNaN(createdAt.getTime()), "expected a cursor");

export const createdAtCursor = (item: { createdAt: string; id: string }): string =>
  `${item.createdAt}_${item.id}`;

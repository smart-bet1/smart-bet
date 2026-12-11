import { formatKeysetCursor, keysetCursor } from "./pagination.ts";

/**
 * `<createdAt ISO instant>_<id>` of the last item of a page, for lists newest first by createdAt,
 * then id: the next page starts after it.
 */
export const createdAtCursorSchema = keysetCursor({
  idPattern: /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/,
});

export const createdAtCursor = (item: { createdAt: string; id: string }): string =>
  formatKeysetCursor(item.createdAt, item.id);

import { z } from "zod";
import { createdAtCursorSchema } from "./cursor.ts";
import { formatKeysetCursor, pageOf, pageQuery } from "./pagination.ts";

// The admin audit log (ADR-003, "Users, Access and Billing": the audit table is readable in the
// admin area). Shared with apps/admin, which shows it read-only.

/** Every action the API writes to the audit log today. */
export const auditActions = [
  "invite.created",
  "invite.resent",
  "invite.revoked",
  "invite.used",
  "access.changed",
  "access.ended",
  "user.blocked",
  "user.unblocked",
  "feedback.status_changed",
] as const;
export type AuditAction = (typeof auditActions)[number];

export const isAuditAction = (value: string): value is AuditAction =>
  (auditActions as readonly string[]).includes(value);

/** Flat JSON: the values an action changed, before or after it. */
export const auditValuesSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);
export type AuditValues = z.infer<typeof auditValuesSchema>;

/** `<at ISO instant>_<record id>` of the last record of a page: the next page starts after it. */
export const auditCursorSchema = createdAtCursorSchema.transform(({ createdAt, id }) => ({
  at: createdAt,
  id,
}));

export const auditCursor = (record: { at: string; id: string }): string =>
  formatKeysetCursor(record.at, record.id);

const auditPaging = pageQuery({ cursor: auditCursorSchema, max: 100, default: 50 });
export const AUDIT_PAGE_DEFAULT = auditPaging.defaultLimit;

/** An email address or an ID, as typed into a filter. */
const party = z.string().trim().min(1).max(320);

/**
 * Query of GET /api/admin/audit. Every filter given must match: `actor` and `target` are an
 * account's email (any case) or an exact ID, and a target email also finds the invites sent to
 * it; `from` and `to` are UTC days, both inclusive.
 */
export const auditQuerySchema = auditPaging.schema
  .extend({
    action: z.enum(auditActions).optional(),
    actor: party.optional(),
    target: party.optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    message: "expected from on or before to",
    path: ["to"],
  });

/** One record of the audit log, with the current email of each ID it names, when one exists. */
export const auditRecordSchema = z.object({
  id: z.uuid(),
  at: z.iso.datetime(),
  /** Null when no signed-in user acted: an operator command, or an invitee registering. */
  actor: z.object({ id: z.string(), email: z.string().nullable() }).nullable(),
  action: z.string(),
  target: z.object({ type: z.string(), id: z.string(), email: z.string().nullable() }),
  before: auditValuesSchema.nullable(),
  after: auditValuesSchema.nullable(),
});
export type AuditRecord = z.infer<typeof auditRecordSchema>;

/** Response of GET /api/admin/audit: newest first; nextCursor is null on the last page. */
export const auditPageSchema = pageOf({ records: z.array(auditRecordSchema) });
export type AuditPage = z.infer<typeof auditPageSchema>;

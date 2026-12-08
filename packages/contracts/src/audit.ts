import { z } from "zod";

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
export const auditCursorSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/,
    "expected a cursor",
  )
  .transform((cursor) => {
    const split = cursor.indexOf("_");
    return { at: new Date(cursor.slice(0, split)), id: cursor.slice(split + 1) };
  })
  .refine(({ at }) => !Number.isNaN(at.getTime()), "expected a cursor");

export const auditCursor = (record: { at: string; id: string }): string =>
  `${record.at}_${record.id}`;

export const AUDIT_PAGE_MAX = 100;
export const AUDIT_PAGE_DEFAULT = 50;

/** An email address or an ID, as typed into a filter. */
const party = z.string().trim().min(1).max(320);

/**
 * Query of GET /api/admin/audit. Every filter given must match: `actor` and `target` are an
 * account's email (any case) or an exact ID, and a target email also finds the invites sent to
 * it; `from` and `to` are UTC days, both inclusive.
 */
export const auditQuerySchema = z
  .object({
    cursor: auditCursorSchema.optional(),
    limit: z.coerce.number().int().min(1).max(AUDIT_PAGE_MAX).optional(),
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
export type AuditQuery = z.input<typeof auditQuerySchema>;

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
export const auditPageSchema = z.object({
  records: z.array(auditRecordSchema),
  nextCursor: z.string().nullable(),
});
export type AuditPage = z.infer<typeof auditPageSchema>;

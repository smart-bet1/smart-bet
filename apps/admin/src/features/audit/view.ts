import { type AuditAction, type AuditRecord, isAuditAction } from "@smart-bet/contracts";
import { formatInstant } from "../../i18n/format.ts";
import type { AuditSearch } from "./api.ts";

// What the audit screen shows for a record, apart from how it is drawn. Values are rendered
// generically, so an action added later shows without a change here.

const SEARCH_KEYS = ["cursor", "action", "actor", "target", "from", "to"] as const;

/** The search in the page's query: single, non-empty values only. */
export function auditSearchFrom(
  params: Readonly<Record<string, string | string[] | undefined>>,
): AuditSearch {
  const search: AuditSearch = {};
  for (const key of SEARCH_KEYS) {
    const value = params[key];
    if (typeof value === "string" && value.trim() !== "") search[key] = value.trim();
  }
  return search;
}

/** The search without its page: the filters a page link keeps. */
export function filtersOf(search: AuditSearch): Omit<AuditSearch, "cursor"> {
  const { cursor: _page, ...filters } = search;
  return filters;
}

/**
 * Who acted. Without an actor, the invitee registering used the invite; every other record
 * without one was written by an operator command.
 */
export type Actor = { kind: "account"; name: string } | { kind: "operator" | "invitee" };

export function actorOf(record: AuditRecord): Actor {
  if (record.actor) return { kind: "account", name: record.actor.email ?? record.actor.id };
  return { kind: record.action === "invite.used" ? "invitee" : "operator" };
}

/** The record's action, if the screen has a name for it; otherwise its code is shown. */
export const knownAction = (record: AuditRecord): AuditAction | null =>
  isAuditAction(record.action) ? record.action : null;

/** What the action was done to: its type, if known, and its email while it exists, or its ID. */
const targetTypes = ["user", "invite", "feedback"] as const;
type TargetType = (typeof targetTypes)[number];

export function targetOf(record: AuditRecord): { type: TargetType | null; name: string } {
  const { type, id, email } = record.target;
  return { type: targetTypes.find((known) => known === type) ?? null, name: email ?? id };
}

/** Shown for a value that is null or absent on one side. */
export const NO_VALUE = "—";

// The values are stored as ISO instants with Z; anything else is shown as it is.
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;

/**
 * An instant in UTC to the second, since several records often share a minute. A value that
 * cannot be read is shown as stored rather than failing the whole page.
 */
export function timeOf(value: string): string {
  try {
    return formatInstant(value, { seconds: true });
  } catch {
    return value;
  }
}

function shown(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return NO_VALUE;
  if (typeof value === "string" && INSTANT.test(value)) return timeOf(value);
  return String(value);
}

export type Change = { field: string; before: string; after: string };

/** Each field the record mentions, once, with its value before and after; instants in UTC. */
export function changesOf(record: AuditRecord): Change[] {
  const before = record.before ?? {};
  const after = record.after ?? {};
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return fields.map((field) => ({
    field,
    before: shown(before[field]),
    after: shown(after[field]),
  }));
}

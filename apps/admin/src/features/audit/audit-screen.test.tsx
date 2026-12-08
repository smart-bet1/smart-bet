import { type AuditRecord, auditActions } from "@smart-bet/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };

// Real catalogue text, so the test shows what an admin reads.
const lookup =
  (namespace: string) =>
  (key: string, values: Record<string, string> = {}) => {
    const path = `${namespace}.${key}`.split(".");
    const found = path.reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages,
    );
    if (typeof found !== "string") throw new Error(`No message ${path.join(".")}`);
    return found.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
  };
vi.mock("next-intl", async (original) => ({
  ...(await original<typeof import("next-intl")>()),
  useTranslations: lookup,
}));

const { AuditScreen } = await import("./audit-screen.tsx");

const ADMIN = { id: "a1", email: "boss@example.com" };
const ann = (id: string) => ({ type: "invite", id, email: "ann@example.com" });
const user = { type: "user", id: "u1", email: "ann@example.com" };

let next = 0;
const record = (fields: Omit<AuditRecord, "id" | "at">): AuditRecord => {
  next += 1;
  return {
    id: `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`,
    at: `2026-12-07T1${next % 10}:30:00.000Z`,
    ...fields,
  };
};

// One record of every action the API writes, with the values it stores.
const records: AuditRecord[] = [
  record({
    actor: ADMIN,
    action: "invite.created",
    target: ann("i2"),
    before: null,
    after: {
      role: "user",
      expiresAt: "2026-12-14T12:00:00.000Z",
      accessUntil: "2027-01-01T00:00:00.000Z",
      revokedInviteIds: "i1",
    },
  }),
  record({
    actor: ADMIN,
    action: "invite.revoked",
    target: ann("i1"),
    before: { usedAt: null },
    after: { usedAt: "2026-12-07T12:00:00.000Z", replacedBy: "i2" },
  }),
  record({
    actor: ADMIN,
    action: "invite.resent",
    target: ann("i2"),
    before: { expiresAt: "2026-12-14T12:00:00.000Z", accessUntil: "2027-01-01T00:00:00.000Z" },
    after: { expiresAt: "2026-12-15T09:00:00.000Z", accessUntil: "2027-01-16T00:00:00.000Z" },
  }),
  record({
    actor: null,
    action: "invite.used",
    target: ann("i2"),
    before: { usedAt: null },
    after: { usedAt: "2026-12-08T10:00:00.000Z", role: "user", accessUntil: null },
  }),
  record({
    actor: ADMIN,
    action: "access.changed",
    target: user,
    before: { accessUntil: "2027-01-16T00:00:00.000Z" },
    after: { accessUntil: "2027-02-01T00:00:00.000Z" },
  }),
  record({
    actor: null,
    action: "access.ended",
    target: user,
    before: { accessUntil: "2027-02-01T00:00:00.000Z" },
    after: { accessUntil: "2026-12-08T11:00:00.000Z" },
  }),
  record({
    actor: ADMIN,
    action: "user.blocked",
    target: user,
    before: { blockedAt: null },
    after: { blockedAt: "2026-12-08T12:00:00.000Z" },
  }),
  record({
    actor: { id: "gone", email: null },
    action: "user.unblocked",
    target: { type: "user", id: "u9", email: null },
    before: { blockedAt: "2026-12-08T12:00:00.000Z" },
    after: { blockedAt: null },
  }),
  record({
    actor: ADMIN,
    action: "feedback.status_changed",
    target: { type: "feedback", id: "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b", email: null },
    before: { status: "new" },
    after: { status: "done" },
  }),
];

/** The grid rows, in order. */
const gridRows = (html: string) => html.split("<tr").filter((tr) => tr.includes("<td"));

const html = renderToStaticMarkup(<AuditScreen records={records} search={{}} />);
const rows = gridRows(html);
const rowOf = (action: (typeof auditActions)[number]) =>
  rows[records.findIndex((r) => r.action === action)] ?? "";
const { Audit } = messages;

describe("AuditScreen", () => {
  it("renders one row for each seeded record, every action covered", () => {
    expect(rows).toHaveLength(records.length);
    expect(new Set(records.map((r) => r.action))).toEqual(new Set(auditActions));
  });

  it.each(auditActions)("names the action %s", (action) => {
    const [group = "", name = ""] = action.split(".");
    const names = Audit.actions as Record<string, Record<string, string>>;
    expect(rowOf(action)).toContain(names[group]?.[name]);
  });

  it("shows the time in UTC with the zone named", () => {
    expect(Audit.columns.at).toContain("UTC");
    expect(rowOf("invite.created")).not.toContain("07.12.2026, 11:30 UTC");
    expect(rowOf("invite.created")).toContain("07.12.2026, 11:30:00 UTC");
  });

  it("shows before → after for every field, instants in UTC", () => {
    const resent = rowOf("invite.resent");
    expect(resent).toContain(
      "expiresAt:</span> 14.12.2026, 12:00:00 UTC → 15.12.2026, 09:00:00 UTC",
    );
    expect(resent).toContain(
      "accessUntil:</span> 01.01.2027, 00:00:00 UTC → 16.01.2027, 00:00:00 UTC",
    );
    const created = rowOf("invite.created");
    expect(created).toContain("role:</span> — → user");
    expect(created).toContain("revokedInviteIds:</span> — → i1");
    expect(rowOf("user.unblocked")).toContain("blockedAt:</span> 08.12.2026, 12:00:00 UTC → —");
    expect(rowOf("access.ended")).toContain(
      "accessUntil:</span> 01.02.2027, 00:00:00 UTC → 08.12.2026, 11:00:00 UTC",
    );
  });

  it("names the actor by email, the operator, the invitee, or a raw ID", () => {
    expect(rowOf("user.blocked")).toContain("boss@example.com");
    expect(rowOf("access.ended")).toContain(Audit.actor.operator);
    expect(rowOf("invite.used")).toContain(Audit.actor.invitee);
    expect(rowOf("user.unblocked")).toContain(">gone<");
  });

  it("names the target's type and its email, or its ID once it is gone", () => {
    expect(rowOf("invite.revoked")).toContain(Audit.targetTypes.invite);
    expect(rowOf("invite.revoked")).toContain("ann@example.com");
    expect(rowOf("user.blocked")).toContain(Audit.targetTypes.user);
    expect(rowOf("user.unblocked")).toContain(">u9<");
    expect(rowOf("feedback.status_changed")).toContain(Audit.targetTypes.feedback);
    expect(rowOf("feedback.status_changed")).toContain("0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b");
  });

  it("offers no way to change a record", () => {
    for (const row of rows) expect(row).not.toContain("<button");
  });

  it("has a filter form that keeps the search and offers every action", () => {
    const filtered = renderToStaticMarkup(
      <AuditScreen
        records={[]}
        search={{ action: "user.blocked", actor: "boss@example.com", from: "2026-12-01" }}
      />,
    );
    expect(filtered).toContain('method="get"');
    expect(filtered).toContain('action="/audit"');
    expect(filtered).toMatch(/<option(?=[^>]*value="user.blocked")(?=[^>]*selected="")/);
    for (const action of auditActions) expect(filtered).toContain(`value="${action}"`);
    expect(filtered).toMatch(/<input(?=[^>]*name="actor")(?=[^>]*value="boss@example.com")/);
    expect(filtered).toMatch(/<input(?=[^>]*name="from")(?=[^>]*value="2026-12-01")/);
    expect(filtered).toContain(Audit.list.empty);
  });

  it("leaves the grid out when the page failed to load", () => {
    const failed = renderToStaticMarkup(<AuditScreen records={null} search={{}} />);
    expect(failed).not.toContain("<table");
    expect(failed).toContain(Audit.filters.submit);
  });
});

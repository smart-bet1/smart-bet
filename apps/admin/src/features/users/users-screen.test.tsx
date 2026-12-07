import type { AdminUser } from "@smart-bet/contracts";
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
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("./actions.ts", () => ({
  inviteUser: vi.fn(),
  resendUserInvite: vi.fn(),
  setLastDay: vi.fn(),
  endAccess: vi.fn(),
  blockUser: vi.fn(),
  unblockUser: vi.fn(),
}));

const { UsersScreen } = await import("./users-screen.tsx");

const row = (fields: Partial<AdminUser>): AdminUser => ({
  id: "u1",
  email: "ann@example.com",
  role: "user",
  accessUntil: "2027-01-01T00:00:00.000Z",
  status: "active",
  expiresAt: null,
  invitedBy: null,
  createdAt: "2026-12-07T21:30:00.000Z",
  blockedAt: null,
  lastSignInAt: null,
  ...fields,
});

const rows = [
  row({}),
  row({ id: "u2", email: "bob@example.com", status: "accessEnded" }),
  row({
    id: "u3",
    email: "max@example.com",
    status: "blocked",
    blockedAt: "2026-12-08T09:00:00.000Z",
    lastSignInAt: "2026-12-08T08:15:00.000Z",
  }),
  row({ id: "i1", email: "eve@example.com", status: "expired", invitedBy: "boss@example.com" }),
  row({ id: "a1", email: "boss@example.com", role: "admin", accessUntil: null }),
];

/** The grid row whose first cell, the email, is this one. */
const rowOf = (html: string, email: string) =>
  html.split("<tr").find((tr) => /^[^>]*><td[^>]*>([^<]*)</.exec(tr)?.[1] === email) ?? "";

describe("UsersScreen", () => {
  const html = renderToStaticMarkup(<UsersScreen rows={rows} today="2026-12-08" />);

  it("shows the last day of access in UTC: the day before the stored instant", () => {
    expect(rowOf(html, "ann@example.com")).toContain("31.12.2026");
    expect(rowOf(html, "boss@example.com")).toContain(messages.Users.lastDay.permanent);
  });

  it("shows when a row was created, in UTC", () => {
    expect(rowOf(html, "ann@example.com")).toContain("07.12.2026, 21:30 UTC");
  });

  it("names each status, an expired invite as «истекло»", () => {
    expect(rowOf(html, "ann@example.com")).toContain(messages.Users.statuses.active);
    expect(rowOf(html, "bob@example.com")).toContain(messages.Users.statuses.accessEnded);
    expect(rowOf(html, "eve@example.com")).toContain("истекло");
    expect(rowOf(html, "max@example.com")).toContain(messages.Users.statuses.blocked);
  });

  it("shows the last sign-in in UTC, or that there was none", () => {
    expect(rowOf(html, "max@example.com")).toContain("08.12.2026, 08:15 UTC");
    expect(rowOf(html, "ann@example.com")).toContain(messages.Users.lastSignIn.never);
    expect(rowOf(html, "eve@example.com")).not.toContain(messages.Users.lastSignIn.never);
  });

  it("offers the actions each row allows", () => {
    const { resend, setLastDay, endAccess, block, unblock } = messages.Users;
    const ann = rowOf(html, "ann@example.com");
    expect(ann).toContain(setLastDay.open);
    expect(ann).toContain(endAccess.open);
    expect(ann).toContain(block.open);
    expect(ann).not.toContain(resend.open);
    expect(ann).not.toContain(unblock.open);
    expect(rowOf(html, "bob@example.com")).not.toContain(endAccess.open);
    expect(rowOf(html, "bob@example.com")).toContain(block.open);
    const max = rowOf(html, "max@example.com");
    expect(max).toContain(unblock.open);
    expect(max).not.toContain(`>${block.open}<`);
    expect(max).not.toContain(endAccess.open);
    expect(rowOf(html, "eve@example.com")).toContain(resend.open);
    expect(rowOf(html, "boss@example.com")).not.toContain("<button");
  });

  it("names who sent an invite, or the operator", () => {
    expect(rowOf(html, "eve@example.com")).toContain("boss@example.com");
    expect(rowOf(html, "ann@example.com")).toContain(messages.Users.invitedBy.none);
  });

  it("has the invite form", () => {
    expect(html).toContain(messages.Users.invite.title);
    const day = /<input[^>]*id="invite-last-day"[^>]*>/.exec(html)?.[0] ?? "";
    expect(day).toContain('type="date"');
    expect(day).toContain('min="2026-12-08"');
    expect(day).toContain("required");
  });
});

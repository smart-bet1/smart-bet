import type { AdminUser } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import { formatDay } from "../../i18n/format.ts";
import {
  initialScreen,
  type Notice,
  noticeMessage,
  type Outcome,
  outcomeOf,
  type ScreenEvent,
  type ScreenState,
  screenReducer,
  type WriteAction,
} from "./flow.ts";

const row: AdminUser = {
  id: "u1",
  email: "ann@example.com",
  role: "user",
  accessUntil: "2027-01-01T00:00:00.000Z",
  status: "active",
  expiresAt: null,
  invitedBy: null,
  createdAt: "2026-12-01T10:00:00.000Z",
};

const run = (...events: ScreenEvent[]): ScreenState => events.reduce(screenReducer, initialScreen);

const ok = (action: WriteAction, email = "ann@example.com"): Outcome => ({
  ok: true,
  notice: { action, email, day: null },
});
const refused: Outcome = { ok: false, error: "accountExists" };

/** The Russian text a notice shows, from the real catalogue. */
const text = (notice: Notice) => {
  const { key, values } = noticeMessage(notice, formatDay);
  const [group = "", name = ""] = key.split(".");
  const template = (messages.Users as unknown as Record<string, Record<string, string>>)[group]?.[
    name
  ];
  if (template === undefined) throw new Error(`No message Users.${key}`);
  return template.replace(/\{(\w+)\}/g, (_, value: string) => values[value] ?? "");
};

describe("outcomeOf", () => {
  it("passes a refusal through", () => {
    expect(outcomeOf("invite", "a@b.c", { ok: false, error: "inviteUsed" })).toEqual({
      ok: false,
      error: "inviteUsed",
    });
  });

  it("reports a new last day as the API stored it, not as typed", () => {
    const outcome = outcomeOf("setLastDay", "ann@example.com", {
      ok: true,
      accessUntil: "2027-05-01T00:00:00.000Z",
    });
    expect(outcome).toEqual({
      ok: true,
      notice: { action: "setLastDay", email: "ann@example.com", day: "2027-04-30" },
    });
  });

  it("names no day when the API's answer could not be read", () => {
    const outcome = outcomeOf("setLastDay", "ann@example.com", { ok: true, accessUntil: null });
    expect(outcome.ok && outcome.notice.day).toBeNull();
  });
});

describe("the notice after each action", () => {
  it.each([
    ["invite", null, "Приглашение отправлено на ann@example.com."],
    ["resend", null, "Приглашение снова отправлено на ann@example.com."],
    ["setLastDay", "2027-04-30", "Последний день доступа ann@example.com: 30.04.2027."],
    ["setLastDay", null, "Последний день доступа ann@example.com изменён."],
    ["endAccess", null, "Доступ ann@example.com закрыт."],
  ] as const)("%s (day %s) → %s", (action, day, expected) => {
    expect(text({ action, email: "ann@example.com", day })).toBe(expected);
  });
});

describe("screenReducer", () => {
  it("shows an invite's success and forgets the form's earlier error", () => {
    const state = run(
      { type: "submitted", target: "invite" },
      { type: "settled", target: "invite", outcome: refused },
      { type: "submitted", target: "invite" },
      { type: "settled", target: "invite", outcome: ok("invite") },
    );
    expect(state).toEqual({
      ...initialScreen,
      notice: { action: "invite", email: "ann@example.com", day: null },
    });
  });

  it("shows an invite's error under the form, pending no more", () => {
    const state = run(
      { type: "submitted", target: "invite" },
      { type: "settled", target: "invite", outcome: refused },
    );
    expect(state.inviteError).toBe("accountExists");
    expect(state.invitePending).toBe(false);
    expect(state.notice).toBeNull();
  });

  it("clears the form's error when the form is edited", () => {
    const state = run(
      { type: "settled", target: "invite", outcome: refused },
      { type: "inviteEdited" },
    );
    expect(state.inviteError).toBeNull();
  });

  it("clears the form's error when another action succeeds", () => {
    const state = run(
      { type: "settled", target: "invite", outcome: refused },
      { type: "open", action: "setLastDay", row },
      { type: "submitted", target: "dialog" },
      { type: "settled", target: "dialog", outcome: ok("setLastDay") },
    );
    expect(state.inviteError).toBeNull();
    expect(state.notice?.action).toBe("setLastDay");
  });

  it.each(["resend", "setLastDay", "endAccess"] as const)(
    "%s: success closes the dialog and shows its notice",
    (action) => {
      const state = run(
        { type: "open", action, row },
        { type: "submitted", target: "dialog" },
        { type: "settled", target: "dialog", outcome: ok(action) },
      );
      expect(state.dialog).toBeNull();
      expect(state.notice?.action).toBe(action);
    },
  );

  it.each(["resend", "setLastDay", "endAccess"] as const)(
    "%s: an error stays in the open dialog, with no notice",
    (action) => {
      const state = run(
        { type: "open", action, row },
        { type: "submitted", target: "dialog" },
        { type: "settled", target: "dialog", outcome: { ok: false, error: "dayPassed" } },
      );
      expect(state.dialog).toEqual({ action, row, pending: false, error: "dayPassed" });
      expect(state.notice).toBeNull();
    },
  );

  it("asks to confirm the end of access: opening it sends nothing and changes nothing", () => {
    const before = run({ type: "settled", target: "invite", outcome: ok("invite") });
    const state = screenReducer(before, { type: "open", action: "endAccess", row });
    expect(state.dialog).toEqual({ action: "endAccess", row, pending: false, error: null });
    // The last notice is cleared, so it is not read as this action's result.
    expect(state.notice).toBeNull();
  });

  it("cancels the confirmation without a result", () => {
    const state = run({ type: "open", action: "endAccess", row }, { type: "close" });
    expect(state).toEqual(initialScreen);
  });

  it("keeps a dialog open while its write is pending", () => {
    const state = run(
      { type: "open", action: "endAccess", row },
      { type: "submitted", target: "dialog" },
      { type: "close" },
    );
    expect(state.dialog?.pending).toBe(true);
  });

  it("clears an earlier error in the dialog when it is submitted again", () => {
    const state = run(
      { type: "open", action: "setLastDay", row },
      { type: "settled", target: "dialog", outcome: refused },
      { type: "submitted", target: "dialog" },
    );
    expect(state.dialog?.error).toBeNull();
  });
});

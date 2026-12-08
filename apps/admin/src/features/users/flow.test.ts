import type { AdminUser } from "@smart-bet/contracts";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import { formatDay } from "../../i18n/format.ts";
import { usersErrorKeys } from "./errors.ts";
import {
  errorMessageKey,
  initialScreen,
  type Notice,
  noticeMessage,
  type Outcome,
  outcomeOf,
  prefilledDay,
  refreshesAfter,
  type ScreenEvent,
  type ScreenState,
  screenReducer,
  type WriteAction,
  writeFor,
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
  blockedAt: null,
  lastSignInAt: null,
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
    ["block", null, "ann@example.com заблокирован: все его сеансы завершены."],
    ["unblock", null, "ann@example.com разблокирован и снова может войти."],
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
      invitesSent: 1,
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

describe("the invite form after a result", () => {
  it("is drawn anew, empty, after each sent invite only", () => {
    const sent = run(
      { type: "submitted", target: "invite" },
      { type: "settled", target: "invite", outcome: ok("invite") },
    );
    expect(sent.invitesSent).toBe(1);
    const refusedAfter = run(
      { type: "submitted", target: "invite" },
      { type: "settled", target: "invite", outcome: refused },
    );
    expect(refusedAfter.invitesSent).toBe(0);
    const dialogDone = run(
      { type: "open", action: "endAccess", row },
      { type: "settled", target: "dialog", outcome: ok("endAccess") },
    );
    expect(dialogDone.invitesSent).toBe(0);
  });
});

describe("refreshesAfter", () => {
  const stale = [
    "accessAlreadyEnded",
    "accessChangeConflict",
    "userAlreadyBlocked",
    "userNotBlocked",
    "inviteUsed",
    "inviteReplaced",
    "inviteNotFound",
    "userNotFound",
    "accountExists",
  ];

  it("reads the list again after a success", () => {
    expect(refreshesAfter(ok("invite"))).toBe(true);
  });

  it.each(usersErrorKeys)("after %s: only when the list is out of date", (error) => {
    expect(refreshesAfter({ ok: false, error })).toBe(stale.includes(error));
  });

  it("keeps the open dialog and its error, which a refresh does not touch", () => {
    const state = run(
      { type: "open", action: "endAccess", row },
      { type: "submitted", target: "dialog" },
      { type: "settled", target: "dialog", outcome: { ok: false, error: "accessAlreadyEnded" } },
    );
    expect(state.dialog?.error).toBe("accessAlreadyEnded");
  });
});

describe("writeFor", () => {
  const actions = () => ({
    resendUserInvite: vi.fn(async () => ok("resend")),
    setLastDay: vi.fn(async () => ok("setLastDay")),
    endAccess: vi.fn(async () => ok("endAccess")),
    blockUser: vi.fn(async () => ok("block")),
    unblockUser: vi.fn(async () => ok("unblock")),
  });

  it("sends a resend with the invite's ID and the typed day", async () => {
    const calls = actions();
    await writeFor({ action: "resend", row }, "2027-02-28", calls)();
    expect(calls.resendUserInvite).toHaveBeenCalledWith("u1", "ann@example.com", "2027-02-28");
    expect(calls.setLastDay).not.toHaveBeenCalled();
    expect(calls.endAccess).not.toHaveBeenCalled();
  });

  it("sends a new last day with the account's ID and the typed day", async () => {
    const calls = actions();
    await writeFor({ action: "setLastDay", row }, "2027-03-31", calls)();
    expect(calls.setLastDay).toHaveBeenCalledWith("u1", "ann@example.com", "2027-03-31");
    expect(calls.resendUserInvite).not.toHaveBeenCalled();
    expect(calls.endAccess).not.toHaveBeenCalled();
  });

  it("sends the end of access on confirmation, with no day", async () => {
    const calls = actions();
    await writeFor({ action: "endAccess", row }, "", calls)();
    expect(calls.endAccess).toHaveBeenCalledWith("u1", "ann@example.com");
    expect(calls.setLastDay).not.toHaveBeenCalled();
  });

  it.each([
    ["block", "blockUser"],
    ["unblock", "unblockUser"],
  ] as const)("sends %s on confirmation, with the account's ID", async (action, call) => {
    const calls = actions();
    await writeFor({ action, row }, "", calls)();
    expect(calls[call]).toHaveBeenCalledWith("u1", "ann@example.com");
    expect(calls.endAccess).not.toHaveBeenCalled();
  });

  it("sends nothing until the returned write is run", () => {
    const calls = actions();
    writeFor({ action: "endAccess", row }, "", calls);
    expect(calls.endAccess).not.toHaveBeenCalled();
  });
});

describe("prefilledDay", () => {
  it.each([
    ["2027-01-31", "2027-01-31"],
    ["2026-12-08", "2026-12-08"],
    ["2026-12-07", undefined],
    ["permanent", undefined],
    ["none", undefined],
  ])("%s with today 2026-12-08 → %s", (lastDay, expected) => {
    expect(prefilledDay(lastDay, "2026-12-08")).toBe(expected);
  });
});

describe("errorMessageKey", () => {
  it("names the day as the invalid input in a dialog, which asks only for a day", () => {
    expect(errorMessageKey("invalid", "dialog")).toBe("invalidDay");
    expect(messages.Users.invalidDay).not.toMatch(/почт/i);
  });

  it("keeps every other error, and the invite form's invalid, as it is", () => {
    expect(errorMessageKey("invalid", "invite")).toBe("errors.invalid");
    expect(errorMessageKey("dayPassed", "dialog")).toBe("errors.dayPassed");
  });
});

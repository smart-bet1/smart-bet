import { type AdminUser, lastDayWithAccess } from "@smart-bet/contracts";
import type { WriteResult } from "./api.ts";
import type { UsersErrorKey } from "./errors.ts";
import type { UserAction } from "./view.ts";

// What the users screen shows after each action, apart from how it is drawn: the result notice,
// the invite form's error and the open dialog. Pure, so every step is unit-tested.

export type WriteAction = "invite" | UserAction;

/** A success to report: which action, for whom, and the last day the API stored, if it said. */
export type Notice = { action: WriteAction; email: string; day: string | null };

export type Outcome = { ok: true; notice: Notice } | { ok: false; error: UsersErrorKey };

/** Turns the API's answer to a write into what the admin is told. */
export function outcomeOf(action: WriteAction, email: string, result: WriteResult): Outcome {
  if (!result.ok) return result;
  // A new last day is reported as the API stored it, not as it was typed.
  const day =
    action === "setLastDay" && result.accessUntil !== null
      ? lastDayWithAccess(result.accessUntil)
      : null;
  // Server action arguments arrive as the browser sent them.
  return { ok: true, notice: { action, email: String(email), day } };
}

export type Dialog = {
  action: UserAction;
  row: AdminUser;
  pending: boolean;
  error: UsersErrorKey | null;
};

export type ScreenState = {
  notice: Notice | null;
  invitePending: boolean;
  inviteError: UsersErrorKey | null;
  dialog: Dialog | null;
};

export type ScreenEvent =
  | { type: "open"; action: UserAction; row: AdminUser }
  | { type: "close" }
  | { type: "inviteEdited" }
  | { type: "submitted"; target: "invite" | "dialog" }
  | { type: "settled"; target: "invite" | "dialog"; outcome: Outcome };

export const initialScreen: ScreenState = {
  notice: null,
  invitePending: false,
  inviteError: null,
  dialog: null,
};

/**
 * Opening a dialog only asks: for end access it is the confirmation step, and nothing is sent
 * until it is confirmed (a "submitted" event). A success closes the dialog and replaces every
 * error and notice with its own; a failure stays where it happened.
 */
export function screenReducer(state: ScreenState, event: ScreenEvent): ScreenState {
  switch (event.type) {
    case "open":
      return {
        ...state,
        notice: null,
        dialog: { action: event.action, row: event.row, pending: false, error: null },
      };
    case "close":
      return state.dialog?.pending ? state : { ...state, dialog: null };
    case "inviteEdited":
      return state.inviteError === null ? state : { ...state, inviteError: null };
    case "submitted":
      if (event.target === "invite")
        return { ...state, notice: null, invitePending: true, inviteError: null };
      return state.dialog === null
        ? state
        : { ...state, dialog: { ...state.dialog, pending: true, error: null } };
    case "settled": {
      const { outcome } = event;
      if (outcome.ok)
        return {
          ...state,
          notice: outcome.notice,
          inviteError: null,
          invitePending: event.target === "invite" ? false : state.invitePending,
          dialog: event.target === "dialog" ? null : state.dialog,
        };
      if (event.target === "invite")
        return { ...state, invitePending: false, inviteError: outcome.error };
      return state.dialog === null
        ? state
        : { ...state, dialog: { ...state.dialog, pending: false, error: outcome.error } };
    }
  }
}

/** The message key and values of a notice under "Users". */
export function noticeMessage(
  notice: Notice,
  formatDay: (day: string) => string,
): { key: `${WriteAction}.done` | "setLastDay.doneUnread"; values: Record<string, string> } {
  const { action, email, day } = notice;
  if (action === "setLastDay")
    return day === null
      ? { key: "setLastDay.doneUnread", values: { email } }
      : { key: "setLastDay.done", values: { email, day: formatDay(day) } };
  return { key: `${action}.done`, values: { email } };
}

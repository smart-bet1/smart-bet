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
  /** Counts sent invites: the form is drawn anew, empty, after each one. */
  invitesSent: number;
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
  invitesSent: 0,
  invitePending: false,
  inviteError: null,
  dialog: null,
};

/**
 * Opening a dialog only asks: for end access, block and unblock it is the confirmation step,
 * and nothing is sent until it is confirmed (a "submitted" event). A success closes the dialog
 * and replaces every error and notice with its own; a failure stays where it happened.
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
      return event.target === "invite"
        ? { ...state, notice: null, invitePending: true, inviteError: null }
        : updateDialog(state, { pending: true, error: null });
    case "settled":
      return event.outcome.ok
        ? succeeded(state, event.target, event.outcome.notice)
        : failed(state, event.target, event.outcome.error);
  }
}

/** Changes the open dialog; without one there is nothing to change. */
const updateDialog = (state: ScreenState, change: Partial<Dialog>): ScreenState =>
  state.dialog === null ? state : { ...state, dialog: { ...state.dialog, ...change } };

function succeeded(state: ScreenState, target: "invite" | "dialog", notice: Notice): ScreenState {
  if (target === "dialog") return { ...state, notice, inviteError: null, dialog: null };
  return {
    ...state,
    notice,
    invitesSent: state.invitesSent + 1,
    inviteError: null,
    invitePending: false,
  };
}

function failed(
  state: ScreenState,
  target: "invite" | "dialog",
  error: UsersErrorKey,
): ScreenState {
  return target === "invite"
    ? { ...state, invitePending: false, inviteError: error }
    : updateDialog(state, { pending: false, error });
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

// Refusals that mean the list is out of date (someone else changed the row): the grid is read
// again. A refusal of what the admin typed, or no answer at all, leaves it as it is.
const STALE_LIST: ReadonlySet<UsersErrorKey> = new Set([
  "accessAlreadyEnded",
  "accessChangeConflict",
  "userAlreadyBlocked",
  "userNotBlocked",
  "inviteUsed",
  "inviteReplaced",
  "inviteNotFound",
  "userNotFound",
  "accountExists",
]);

/** Whether the grid should be read again after this outcome. */
export const refreshesAfter = (outcome: Outcome): boolean =>
  outcome.ok || STALE_LIST.has(outcome.error);

/** The server actions a dialog can call. */
export type DialogActions = {
  resendUserInvite: (id: string, email: string, lastDay: string) => Promise<Outcome>;
  setLastDay: (id: string, email: string, lastDay: string) => Promise<Outcome>;
  endAccess: (id: string, email: string) => Promise<Outcome>;
  blockUser: (id: string, email: string) => Promise<Outcome>;
  unblockUser: (id: string, email: string) => Promise<Outcome>;
};

/**
 * The write a dialog sends when it is submitted: the day typed for resend and set-day; for end
 * access, block and unblock, which are confirmed rather than filled in, none.
 */
export function writeFor(
  dialog: Pick<Dialog, "action" | "row">,
  day: string,
  actions: DialogActions,
): () => Promise<Outcome> {
  const { id, email } = dialog.row;
  switch (dialog.action) {
    case "resend":
      return () => actions.resendUserInvite(id, email, day);
    case "setLastDay":
      return () => actions.setLastDay(id, email, day);
    case "endAccess":
      return () => actions.endAccess(id, email);
    case "block":
      return () => actions.blockUser(id, email);
    case "unblock":
      return () => actions.unblockUser(id, email);
  }
}

/**
 * The day a dialog's date input starts with: the row's last day (`YYYY-MM-DD`, or "permanent" or
 * "none"), unless it is before `today`, which the input would refuse.
 */
export function prefilledDay(lastDay: string, today: string): string | undefined {
  return /^\d{4}-\d{2}-\d{2}$/.test(lastDay) && lastDay >= today ? lastDay : undefined;
}

/**
 * The message key under "Users" of an error where it is shown: a dialog asks only for a day, so
 * its invalid input is the day.
 */
export function errorMessageKey(
  error: UsersErrorKey,
  where: "invite" | "dialog",
): `errors.${UsersErrorKey}` | "invalidDay" {
  return error === "invalid" && where === "dialog" ? "invalidDay" : `errors.${error}`;
}

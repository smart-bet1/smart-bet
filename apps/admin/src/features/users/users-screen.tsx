"use client";

import type { AdminUser } from "@smart-bet/contracts";
import {
  Badge,
  Button,
  DataGrid,
  type DataGridColumn,
  type DataGridLabels,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
} from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type Dispatch, type FormEvent, useMemo, useReducer } from "react";
import { formatDay, formatInstant } from "../../i18n/format.ts";
import {
  blockUser,
  endAccess,
  inviteUser,
  resendUserInvite,
  setLastDay,
  unblockUser,
} from "./actions.ts";
import {
  type Dialog as DialogState,
  errorMessageKey,
  initialScreen,
  noticeMessage,
  type Outcome,
  prefilledDay,
  refreshesAfter,
  type ScreenEvent,
  type ScreenState,
  screenReducer,
  writeFor,
} from "./flow.ts";
import {
  actionsFor,
  confirmedActions,
  isInvite,
  lastDayOf,
  rowKey,
  type UserAction,
} from "./view.ts";

type Send = Dispatch<ScreenEvent>;

const DIALOG_ACTIONS = { resendUserInvite, setLastDay, endAccess, blockUser, unblockUser };

/** Ends or takes away something the user has: drawn as a destructive button. */
const DESTRUCTIVE: ReadonlySet<UserAction> = new Set(["endAccess", "block"]);

/** Runs a server action and reports it; a thrown action (admin server unreachable) as failed. */
async function perform(send: Send, target: "invite" | "dialog", write: () => Promise<Outcome>) {
  send({ type: "submitted", target });
  const outcome = await write().catch((): Outcome => ({ ok: false, error: "unavailable" }));
  send({ type: "settled", target, outcome });
  return outcome;
}

function useGridLabels(): DataGridLabels {
  const t = useTranslations("DataGrid");
  const tUsers = useTranslations("Users");
  return useMemo(
    () => ({
      selectAll: t("selectAll"),
      dateFrom: t("dateFrom"),
      dateTo: t("dateTo"),
      invalidOddsPrefix: t("invalidOddsPrefix"),
      empty: tUsers("list.empty"),
      pagination: t("pagination"),
      firstPage: t("firstPage"),
      previousPage: t("previousPage"),
      nextPage: t("nextPage"),
      lastPage: t("lastPage"),
    }),
    [t, tUsers],
  );
}

function useColumns(send: Send): readonly DataGridColumn<AdminUser>[] {
  const t = useTranslations("Users");
  return useMemo(() => {
    const lastDay = (row: AdminUser) => {
      const day = lastDayOf(row);
      return day === "permanent" || day === "none" ? t(`lastDay.${day}`) : formatDay(day);
    };
    return [
      { id: "email", header: t("columns.email"), value: (row) => row.email, width: 230 },
      {
        id: "role",
        header: t("columns.role"),
        value: (row) => t(`roles.${row.role}`),
        width: 120,
      },
      { id: "lastDay", header: t("columns.lastDay"), value: lastDay, width: 210 },
      {
        id: "status",
        header: t("columns.status"),
        value: (row) => t(`statuses.${row.status}`),
        render: (row) => (
          <Badge variant={row.status === "active" ? "secondary" : "outline"}>
            {t(`statuses.${row.status}`)}
          </Badge>
        ),
        width: 140,
      },
      {
        id: "invitedBy",
        header: t("columns.invitedBy"),
        value: (row) => row.invitedBy ?? t("invitedBy.none"),
        width: 200,
      },
      {
        id: "lastSignIn",
        header: t("columns.lastSignIn"),
        // Only an account signs in; an invite row has no sign-in to show.
        value: (row) =>
          row.lastSignInAt
            ? formatInstant(row.lastSignInAt)
            : isInvite(row)
              ? ""
              : t("lastSignIn.never"),
        width: 180,
      },
      {
        id: "createdAt",
        header: t("columns.createdAt"),
        value: (row) => formatInstant(row.createdAt),
        width: 180,
      },
      {
        id: "actions",
        header: t("columns.actions"),
        value: () => "",
        render: (row) => (
          <div className="flex gap-1">
            {actionsFor(row).map((action) => (
              <Button
                key={action}
                size="sm"
                variant={DESTRUCTIVE.has(action) ? "destructive" : "outline"}
                onClick={() => send({ type: "open", action, row })}
              >
                {t(`${action}.open`)}
              </Button>
            ))}
          </div>
        ),
        width: 360,
      },
    ];
  }, [t, send]);
}

function InviteForm({ state, send, today }: { state: ScreenState; send: Send; today: string }) {
  const t = useTranslations("Users");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("invite-email") ?? "");
    const day = String(data.get("invite-last-day") ?? "");
    await perform(send, "invite", () => inviteUser(email, day));
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <h2 className="font-semibold text-lg">{t("invite.title")}</h2>
      {/* A new key after each sent invite draws the form anew, empty. */}
      <form
        key={state.invitesSent}
        onSubmit={submit}
        onChange={() => send({ type: "inviteEdited" })}
        className="flex flex-wrap items-end gap-3"
      >
        <div className="w-72">
          <Field id="invite-email" type="email" autoComplete="off" label={t("fields.email")} />
        </div>
        <div className="w-56">
          <Field id="invite-last-day" type="date" min={today} label={t("fields.lastDay")} />
        </div>
        <Button type="submit" disabled={state.invitePending}>
          {state.invitePending ? t("pending") : t("invite.submit")}
        </Button>
      </form>
      {state.inviteError && (
        <FormMessage tone="error">{t(errorMessageKey(state.inviteError, "invite"))}</FormMessage>
      )}
    </section>
  );
}

function ActionDialog({ dialog, send, today }: { dialog: DialogState; send: Send; today: string }) {
  const t = useTranslations("Users");
  const { action, row, pending, error } = dialog;
  const { email } = row;

  const submitDay = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const day = String(new FormData(event.currentTarget).get("last-day") ?? "");
    void perform(send, "dialog", writeFor(dialog, day, DIALOG_ACTIONS));
  };

  const footer = (submit: string, destructive = false, onClick?: () => void) => (
    <DialogFooter>
      <DialogClose asChild>
        <Button variant="outline" disabled={pending}>
          {t("cancel")}
        </Button>
      </DialogClose>
      <Button
        type={onClick ? "button" : "submit"}
        variant={destructive ? "destructive" : "default"}
        disabled={pending}
        onClick={onClick}
      >
        {pending ? t("pending") : submit}
      </Button>
    </DialogFooter>
  );

  return (
    <Dialog open onOpenChange={(open) => open || send({ type: "close" })}>
      <DialogContent closeLabel={t("close")}>
        <DialogHeader>
          <DialogTitle>{t(`${action}.title`)}</DialogTitle>
          <DialogDescription>{t(`${action}.description`, { email })}</DialogDescription>
        </DialogHeader>
        {confirmedActions.has(action) ? (
          <div className="flex flex-col gap-4">
            {error && <FormMessage tone="error">{t(errorMessageKey(error, "dialog"))}</FormMessage>}
            {footer(t(`${action}.submit`), DESTRUCTIVE.has(action), () => {
              void perform(send, "dialog", writeFor(dialog, "", DIALOG_ACTIONS));
            })}
          </div>
        ) : (
          <form onSubmit={submitDay} className="flex flex-col gap-4">
            <Field
              id="last-day"
              type="date"
              min={today}
              label={t("fields.lastDay")}
              defaultValue={prefilledDay(lastDayOf(row), today)}
            />
            {error && <FormMessage tone="error">{t(errorMessageKey(error, "dialog"))}</FormMessage>}
            {footer(t(`${action}.submit`))}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The users screen below its title: the invite form, the grid and its row actions. `today` is
 * the UTC day the server rendered on, the earliest last day the date inputs offer.
 */
export function UsersScreen({ rows, today }: { rows: readonly AdminUser[]; today: string }) {
  const t = useTranslations("Users");
  const router = useRouter();
  const [state, dispatch] = useReducer(screenReducer, initialScreen);
  // Stable, so the grid's columns are built once.
  const send = useMemo<Send>(
    () => (event) => {
      dispatch(event);
      // The grid comes from the server: render the page again to show the change. A refresh keeps
      // this component's state, so an open dialog and its error stay.
      if (event.type === "settled" && refreshesAfter(event.outcome)) router.refresh();
    },
    [router],
  );
  const columns = useColumns(send);
  const labels = useGridLabels();
  const notice = state.notice && noticeMessage(state.notice, formatDay);

  return (
    <div className="flex flex-col gap-4">
      <InviteForm state={state} send={send} today={today} />
      {/* Stays mounted and is filled, so screen readers announce each result. */}
      <div className="min-h-5">
        <FormMessage tone="info">{notice ? t(notice.key, notice.values) : ""}</FormMessage>
      </div>
      <DataGrid
        label={t("gridLabel")}
        columns={columns}
        rows={rows}
        getRowId={rowKey}
        labels={labels}
      />
      {state.dialog && (
        <ActionDialog
          key={`${state.dialog.action}:${rowKey(state.dialog.row)}`}
          dialog={state.dialog}
          send={send}
          today={today}
        />
      )}
    </div>
  );
}

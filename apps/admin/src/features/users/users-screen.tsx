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
import { type FormEvent, useCallback, useMemo, useState } from "react";
import { formatDay, formatInstant } from "../../i18n/format.ts";
import { endAccess, inviteUser, resendUserInvite, setLastDay } from "./actions.ts";
import type { WriteResult } from "./api.ts";
import type { UsersErrorKey } from "./errors.ts";
import { actionsFor, lastDayOf, type UserAction } from "./view.ts";

type Open = { action: UserAction; row: AdminUser };

// A thrown server action (e.g. the admin server unreachable) is reported like a failed call.
const settle = (write: () => Promise<WriteResult>): Promise<WriteResult> =>
  write().catch((): WriteResult => ({ ok: false, error: "unavailable" }));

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

function useColumns(open: (next: Open) => void): readonly DataGridColumn<AdminUser>[] {
  const t = useTranslations("Users");
  return useMemo(() => {
    const lastDay = (row: AdminUser) => {
      const day = lastDayOf(row);
      return day === "permanent" || day === "none" ? t(`lastDay.${day}`) : formatDay(day);
    };
    return [
      { id: "email", header: t("columns.email"), value: (row) => row.email, width: 240 },
      {
        id: "role",
        header: t("columns.role"),
        value: (row) => t(`roles.${row.role}`),
        width: 130,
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
        width: 150,
      },
      {
        id: "invitedBy",
        header: t("columns.invitedBy"),
        value: (row) => row.invitedBy ?? t("invitedBy.none"),
        width: 220,
      },
      {
        id: "createdAt",
        header: t("columns.createdAt"),
        value: (row) => formatInstant(row.createdAt),
        width: 190,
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
                variant={action === "endAccess" ? "destructive" : "outline"}
                onClick={() => open({ action, row })}
              >
                {t(`${action}.open`)}
              </Button>
            ))}
          </div>
        ),
        width: 280,
      },
    ];
  }, [t, open]);
}

function InviteForm({
  onStart,
  onDone,
}: {
  onStart: () => void;
  onDone: (notice: string) => void;
}) {
  const t = useTranslations("Users");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<UsersErrorKey | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("invite-email") ?? "");
    onStart();
    setPending(true);
    const result = await settle(() => inviteUser(email, String(data.get("invite-last-day") ?? "")));
    setPending(false);
    if (!result.ok) return setError(result.error);
    setError(null);
    form.reset();
    onDone(t("invite.done", { email }));
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <h2 className="font-semibold text-lg">{t("invite.title")}</h2>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <div className="w-72">
          <Field id="invite-email" type="email" autoComplete="off" label={t("fields.email")} />
        </div>
        <div className="w-56">
          <Field id="invite-last-day" type="date" label={t("fields.lastDay")} />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? t("pending") : t("invite.submit")}
        </Button>
      </form>
      {error && <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>}
    </section>
  );
}

function ActionDialog({
  open,
  onClose,
  onDone,
}: {
  open: Open | null;
  onClose: () => void;
  onDone: (notice: string) => void;
}) {
  const t = useTranslations("Users");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<UsersErrorKey | null>(null);

  const onOpenChange = (next: boolean) => {
    if (next || pending) return;
    setError(null);
    onClose();
  };

  const run = async (write: () => Promise<WriteResult>, done: (result: WriteResult) => string) => {
    setPending(true);
    const result = await settle(write);
    setPending(false);
    if (!result.ok) return setError(result.error);
    setError(null);
    onClose();
    onDone(done(result));
  };

  if (open === null) return null;
  const { action, row } = open;
  const email = row.email;
  const current = lastDayOf(row);

  const submitDay = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const day = String(new FormData(event.currentTarget).get("last-day") ?? "");
    if (action === "resend")
      return run(
        () => resendUserInvite(row.id, day),
        () => t("resend.done", { email }),
      );
    return run(
      () => setLastDay(row.id, day),
      () => t("setLastDay.done", { email, day: formatDay(day) }),
    );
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
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("close")}>
        <DialogHeader>
          <DialogTitle>{t(`${action}.title`)}</DialogTitle>
          <DialogDescription>{t(`${action}.description`, { email })}</DialogDescription>
        </DialogHeader>
        {action === "endAccess" ? (
          <div className="flex flex-col gap-4">
            {error && <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>}
            {footer(t("endAccess.submit"), true, () =>
              run(
                () => endAccess(row.id),
                () => t("endAccess.done", { email }),
              ),
            )}
          </div>
        ) : (
          <form onSubmit={submitDay} className="flex flex-col gap-4">
            <Field
              id="last-day"
              type="date"
              label={t("fields.lastDay")}
              defaultValue={current === "permanent" || current === "none" ? undefined : current}
            />
            {error && <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>}
            {footer(t(`${action}.submit`))}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The users screen below its title: the invite form, the grid and its row actions. */
export function UsersScreen({ rows }: { rows: readonly AdminUser[] }) {
  const t = useTranslations("Users");
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState<Open | null>(null);
  // Opening an action clears the last result, so it is not read as this action's.
  const openAction = useCallback((next: Open) => {
    setNotice("");
    setOpen(next);
  }, []);
  const columns = useColumns(openAction);
  const labels = useGridLabels();

  const done = (next: string) => {
    setNotice(next);
    // The grid comes from the server: render the page again to show the change.
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-4">
      <InviteForm onStart={() => setNotice("")} onDone={done} />
      {/* Stays mounted and is filled, so screen readers announce each result. */}
      <div className="min-h-5">
        <FormMessage tone="info">{notice}</FormMessage>
      </div>
      <DataGrid
        label={t("gridLabel")}
        columns={columns}
        rows={rows}
        getRowId={(row) => `${row.status}:${row.id}`}
        labels={labels}
      />
      <ActionDialog
        key={open ? `${open.action}:${open.row.id}` : "closed"}
        open={open}
        onClose={() => setOpen(null)}
        onDone={done}
      />
    </div>
  );
}

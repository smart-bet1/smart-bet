"use client";

import { SAVED_FILTER_NAME_MAX_LENGTH } from "@smart-bet/contracts";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FormMessage,
} from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState, useTransition } from "react";
import { deleteFilter, renameFilter } from "./actions.ts";
import type { ChangeResult } from "./api.ts";
import { SAVED_FILTERS_HEADING_ID } from "./view.ts";

type Outcome = { kind: "renamed"; name: string } | { kind: "failed"; answer: ChangeResult };

const UNAVAILABLE: ChangeResult = { ok: false, error: "unavailable" };

/** Renames a saved filter in place, or deletes it once the user confirms. */
export function FilterActions({ id, name }: { id: string; name: string }) {
  const t = useTranslations("SavedFilters");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const fieldId = `rename-${id}`;
  const renameButton = useRef<HTMLButtonElement>(null);
  // Set when the form closes, so focus goes back to the button that opened it, not the page.
  const refocus = useRef(false);
  const deleted = useRef(false);

  useEffect(() => {
    if (renaming || !refocus.current) return;
    refocus.current = false;
    renameButton.current?.focus();
  }, [renaming]);

  const closeForm = () => {
    refocus.current = true;
    setRenaming(false);
  };

  const rename = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = String(new FormData(event.currentTarget).get(fieldId) ?? "").trim();
    startTransition(async () => {
      const answer = await renameFilter(id, next).catch(() => UNAVAILABLE);
      if (!answer.ok) return setOutcome({ kind: "failed", answer });
      closeForm();
      setOutcome({ kind: "renamed", name: next });
      router.refresh();
    });
  };

  const remove = () => {
    startTransition(async () => {
      const answer = await deleteFilter(id).catch(() => UNAVAILABLE);
      deleted.current = answer.ok || answer.error === "notFound";
      setConfirming(false);
      // A filter already gone is gone either way: the list is read again and drops it.
      if (answer.ok || answer.error === "notFound") router.refresh();
      if (!answer.ok) setOutcome({ kind: "failed", answer });
    });
  };

  const error = outcome?.kind === "failed" && !outcome.answer.ok ? outcome.answer.error : null;

  return (
    <div className="flex flex-col gap-2">
      {renaming ? (
        <form
          aria-label={t("rename.label", { name })}
          onSubmit={rename}
          className="flex flex-wrap items-end gap-2"
        >
          <Field
            id={fieldId}
            label={t("rename.name")}
            defaultValue={name}
            maxLength={SAVED_FILTER_NAME_MAX_LENGTH}
            autoComplete="off"
            autoFocus
          />
          <Button type="submit" disabled={pending}>
            {t("rename.submit")}
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setOutcome(null);
              closeForm();
            }}
          >
            {t("rename.cancel")}
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            ref={renameButton}
            variant="outline"
            size="sm"
            aria-label={t("rename.openLabel", { name })}
            onClick={() => {
              setOutcome(null);
              setRenaming(true);
            }}
          >
            {t("rename.open")}
          </Button>
          <Dialog open={confirming} onOpenChange={setConfirming}>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm" aria-label={t("delete.openLabel", { name })}>
                {t("delete.open")}
              </Button>
            </DialogTrigger>
            <DialogContent
              closeLabel={t("delete.close")}
              onCloseAutoFocus={(event) => {
                // The row and its button leave the list: focus goes to the page's heading.
                if (!deleted.current) return;
                event.preventDefault();
                document.getElementById(SAVED_FILTERS_HEADING_ID)?.focus();
              }}
            >
              <DialogHeader>
                <DialogTitle>{t("delete.title", { name })}</DialogTitle>
                <DialogDescription>{t("delete.description")}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">{t("delete.cancel")}</Button>
                </DialogClose>
                <Button variant="destructive" onClick={remove} disabled={pending}>
                  {t("delete.confirm")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}
      {/* Stays mounted and is filled, so screen readers announce each result. */}
      <div className="min-h-5">
        {error !== null ? (
          <FormMessage tone="error">
            {t(`change.errors.${error}`, { max: SAVED_FILTER_NAME_MAX_LENGTH })}
          </FormMessage>
        ) : (
          <FormMessage tone="info">
            {outcome?.kind === "renamed" ? t("rename.done", { name: outcome.name }) : ""}
          </FormMessage>
        )}
      </div>
    </div>
  );
}

"use client";

import { SAVED_FILTER_NAME_MAX_LENGTH } from "@smart-bet/contracts";
import { Button, Field, FormMessage } from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState, useTransition } from "react";
import { SAVED_FILTERS_PATH } from "../../lib/paths.ts";
import { saveBazaFilter } from "./actions.ts";
import type { SaveResult } from "./api.ts";
import type { BazaSearch } from "./view.ts";

/**
 * Saves the page's filters under a name the user types. Saved filters keep corridor searches only,
 * so in twins mode the form is disabled and says why.
 */
export function SaveFilter({ search, twins = false }: { search: BazaSearch; twins?: boolean }) {
  const t = useTranslations("Baza.save");
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ answer: SaveResult; name: string } | null>(null);
  const twinsHintId = useId();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("savedFilterName") ?? "").trim();
    startTransition(async () => {
      const answer = await saveBazaFilter(name, search).catch(
        (): SaveResult => ({ ok: false, error: "unavailable" }),
      );
      setResult({ answer, name });
      if (answer.ok) form.reset();
    });
  };

  return (
    <form aria-label={t("label")} onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <Field
          id="savedFilterName"
          label={t("name")}
          maxLength={SAVED_FILTER_NAME_MAX_LENGTH}
          autoComplete="off"
          disabled={twins}
          aria-describedby={twins ? twinsHintId : undefined}
        />
        <Button type="submit" variant="outline" disabled={pending || twins}>
          {t("submit")}
        </Button>
        <Link href={SAVED_FILTERS_PATH} className={buttonVariants({ variant: "ghost" })}>
          {t("myFilters")}
        </Link>
      </div>
      {twins && (
        <p id={twinsHintId} className="text-muted-foreground text-sm">
          {t("twinsHint")}
        </p>
      )}
      {/* Stays mounted and is filled, so screen readers announce each result. */}
      <div className="min-h-5">
        {result?.answer.ok === false ? (
          <FormMessage tone="error">{t(`errors.${result.answer.error}`)}</FormMessage>
        ) : (
          <FormMessage tone="info">
            {result?.answer.ok ? t("saved", { name: result.name }) : ""}
          </FormMessage>
        )}
      </div>
    </form>
  );
}

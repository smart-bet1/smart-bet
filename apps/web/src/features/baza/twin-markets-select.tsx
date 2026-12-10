"use client";

import { DEFAULT_TWIN_MARKETS, matchGridColumns } from "@smart-bet/contracts";
import { NativeSelect, NativeSelectOption } from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useTransition } from "react";
import { useMarketNames } from "./market-names.ts";
import { type BazaSearch, bazaHref, withTwinMarkets } from "./view.ts";

const EXACT = DEFAULT_TWIN_MARKETS.join(",");

/**
 * The markets a twins search compares: 1X2 (exact twins) or one market (single-market twins). A
 * set the URL names otherwise is shown as it is, so the picker never hides the search. Beside it,
 * the typed values another choice may drop.
 */
export function TwinMarketsSelect({
  search,
  markets,
}: {
  search: BazaSearch;
  markets: readonly string[];
}) {
  const t = useTranslations("Baza");
  const names = useMarketNames();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const id = useId();
  const noteId = useId();
  const value = markets.join(",");
  const known = value === EXACT || (matchGridColumns as readonly string[]).includes(value);
  const typed = matchGridColumns.filter(
    (column) => markets.includes(column) && search[column] !== undefined,
  );
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor={id} className="text-muted-foreground">
        {t("mode.markets")}
      </label>
      <NativeSelect
        id={id}
        size="sm"
        value={value}
        aria-busy={pending || undefined}
        aria-describedby={typed.length > 0 ? noteId : undefined}
        onChange={(event) => {
          const href = bazaHref(withTwinMarkets(search, event.target.value.split(",")));
          startTransition(() => router.replace(href, { scroll: false }));
        }}
      >
        <NativeSelectOption value={EXACT}>{t("mode.exact")}</NativeSelectOption>
        {matchGridColumns.map((column) => (
          <NativeSelectOption key={column} value={column}>
            {t("mode.single", { market: names([column]) })}
          </NativeSelectOption>
        ))}
        {!known && (
          <NativeSelectOption value={value}>
            {t("mode.custom", { markets: names(markets) })}
          </NativeSelectOption>
        )}
      </NativeSelect>
      {typed.length > 0 && (
        <span id={noteId} className="text-muted-foreground">
          {t("mode.marketsWillDrop", { columns: names(typed) })}
        </span>
      )}
    </div>
  );
}

"use client";

import { DEFAULT_TWIN_MARKETS, matchGridColumns } from "@smart-bet/contracts";
import { NativeSelect, NativeSelectOption } from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useTransition } from "react";
import { type BazaSearch, bazaHref, withTwinMarkets } from "./view.ts";

const EXACT = DEFAULT_TWIN_MARKETS.join(",");

/**
 * The markets a twins search compares: 1X2 (exact twins) or one market (single-market twins). A
 * set the URL names otherwise is shown as it is, so the picker never hides the search.
 */
export function TwinMarketsSelect({
  search,
  markets,
}: {
  search: BazaSearch;
  markets: readonly string[];
}) {
  const t = useTranslations("Baza");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const id = useId();
  const value = markets.join(",");
  const known = value === EXACT || (matchGridColumns as readonly string[]).includes(value);
  const name = (market: string) =>
    (matchGridColumns as readonly string[]).includes(market)
      ? t(`columns.${market as (typeof matchGridColumns)[number]}`)
      : market;
  return (
    <div className="flex items-center gap-2 text-sm">
      <label htmlFor={id} className="text-muted-foreground">
        {t("mode.markets")}
      </label>
      <NativeSelect
        id={id}
        size="sm"
        value={value}
        aria-busy={pending || undefined}
        onChange={(event) => {
          const href = bazaHref(withTwinMarkets(search, event.target.value.split(",")));
          startTransition(() => router.replace(href, { scroll: false }));
        }}
      >
        <NativeSelectOption value={EXACT}>{t("mode.exact")}</NativeSelectOption>
        {matchGridColumns.map((column) => (
          <NativeSelectOption key={column} value={column}>
            {t("mode.single", { market: t(`columns.${column}`) })}
          </NativeSelectOption>
        ))}
        {!known && (
          <NativeSelectOption value={value}>
            {t("mode.custom", { markets: markets.map(name).join(", ") })}
          </NativeSelectOption>
        )}
      </NativeSelect>
    </div>
  );
}

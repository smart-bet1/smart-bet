import { DEFAULT_TWIN_MARKETS } from "@smart-bet/contracts";
import { FormMessage } from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMarketNames } from "./market-names.ts";
import { TwinMarketsSelect } from "./twin-markets-select.tsx";
import {
  type BazaSearch,
  bazaHref,
  droppedBySwitchOf,
  missingTwinValuesOf,
  modeOf,
  type SearchMode,
  twinMarketsOf,
  withMode,
} from "./view.ts";

const MODES: readonly SearchMode[] = ["corridor", "twins"];

/**
 * Corridor or exact twins: links, so a switch is the page's URL and works before hydration. In
 * twins mode, the markets compared and what the search still needs. Odds a switch or a pasted
 * twins link drops are named, never removed silently.
 */
export function ModeSwitch({
  search,
  droppedFromLink = [],
}: {
  search: BazaSearch;
  /** Columns whose odds the page's twins link carried outside its markets (droppedFromLinkOf). */
  droppedFromLink?: readonly string[];
}) {
  const t = useTranslations("Baza");
  const names = useMarketNames();
  const mode = modeOf(search);
  const dropped = mode === "corridor" ? droppedBySwitchOf(search) : [];
  const markets = twinMarketsOf(search);
  const missing = missingTwinValuesOf(search);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <nav aria-label={t("mode.label")} className="flex gap-2">
          {MODES.map((option) => (
            <Link
              key={option}
              href={bazaHref(withMode(search, option))}
              aria-current={option === mode ? "page" : undefined}
              className={buttonVariants({
                variant: option === mode ? "default" : "outline",
                size: "sm",
              })}
            >
              {t(`mode.${option}`)}
            </Link>
          ))}
        </nav>
        {mode === "twins" && <TwinMarketsSelect search={search} markets={markets} />}
      </div>
      {dropped.length > 0 && (
        <p className="text-muted-foreground text-sm">
          {t("mode.willDrop", {
            columns: names(dropped),
            markets: names(DEFAULT_TWIN_MARKETS),
          })}
        </p>
      )}
      {mode === "twins" && droppedFromLink.length > 0 && (
        <FormMessage tone="info">
          {t("mode.linkDropped", { columns: names(droppedFromLink), markets: names(markets) })}
        </FormMessage>
      )}
      {mode === "twins" &&
        (missing.length > 0 ? (
          <FormMessage tone="info">{t("mode.missing", { columns: names(missing) })}</FormMessage>
        ) : (
          <p className="text-muted-foreground text-sm">
            {t("mode.twinsHint", { markets: names(markets) })}
          </p>
        ))}
    </div>
  );
}

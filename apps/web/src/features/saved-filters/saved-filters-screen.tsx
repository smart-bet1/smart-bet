import type { SavedFilter } from "@smart-bet/contracts";
import { FormMessage } from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { formatDate, formatDateTime } from "../../i18n/format.ts";
import { bazaLinkOf } from "../../lib/baza-link.ts";
import { BAZA_PATH } from "../../lib/paths.ts";
import type { ListResult } from "./api.ts";
import { FilterActions } from "./filter-actions.tsx";
import { type Condition, conditionsOf, type KickoffBound, savedFiltersHref } from "./view.ts";

const pageLink = buttonVariants({ variant: "outline", size: "sm" });

/** A kickoff bound as text: a day as it is, a moment in the user's zone. */
function boundText(bound: KickoffBound, timeZone: string): string {
  // A day is a calendar date already in the user's zone: shown as is, not moved again.
  return "day" in bound
    ? formatDate(`${bound.day}T00:00:00Z`, { locale: "ru", timeZone: "UTC" })
    : formatDateTime(bound.instant, { locale: "ru", timeZone });
}

/** One condition of a saved filter as the user reads it, e.g. "П1 2.1". */
function ConditionText({ condition, timeZone }: { condition: Condition; timeZone: string }) {
  const t = useTranslations("SavedFilters.conditions");
  const columns = useTranslations("Baza.columns");
  switch (condition.kind) {
    case "odds":
      return t("odds", { column: columns(condition.column), value: condition.value });
    case "championship":
      return t("championship");
    case "team":
      return t("team", { side: t(`sides.${condition.side}`) });
    case "kickoff": {
      const { from, to } = condition;
      if (from && to)
        return t("kickoffRange", {
          from: boundText(from, timeZone),
          to: boundText(to, timeZone),
        });
      if (from) return t("kickoffFrom", { from: boundText(from, timeZone) });
      return to ? t("kickoffTo", { to: boundText(to, timeZone) }) : null;
    }
    case "period":
      return t("kickoffPeriod", { period: t(`periods.${condition.period}`) });
  }
}

function FilterItem({ filter, timeZone }: { filter: SavedFilter; timeZone: string }) {
  const t = useTranslations("SavedFilters");
  const conditions = conditionsOf(filter.state.filters, timeZone);
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold text-lg">{filter.name}</h2>
        <time dateTime={filter.createdAt} className="text-muted-foreground text-sm">
          {t("created", { date: formatDate(filter.createdAt, { locale: "ru", timeZone }) })}
        </time>
      </div>
      {conditions.length === 0 ? (
        <p className="text-sm">{t("conditions.all")}</p>
      ) : (
        <ul
          aria-label={t("conditions.label", { name: filter.name })}
          className="flex flex-wrap gap-x-4 gap-y-1 text-sm"
        >
          {conditions.map((condition) => (
            <li key={condition.kind === "odds" ? condition.column : condition.kind}>
              <ConditionText condition={condition} timeZone={timeZone} />
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-start gap-2">
        <Link href={bazaLinkOf(filter.state.filters, timeZone)} className={pageLink}>
          {t("open")}
        </Link>
        <FilterActions id={filter.id} name={filter.name} />
      </div>
    </li>
  );
}

/** Pages by the API's cursor: back to the first page, or on to the next one. */
function Pager({ cursor, nextCursor }: { cursor: string | undefined; nextCursor: string | null }) {
  const t = useTranslations("SavedFilters.pages");
  if (cursor === undefined && nextCursor === null) return null;
  return (
    <nav aria-label={t("label")} className="flex gap-2">
      {cursor !== undefined && (
        <Link href={savedFiltersHref()} className={pageLink}>
          {t("first")}
        </Link>
      )}
      {nextCursor !== null && (
        <Link href={savedFiltersHref(nextCursor)} className={pageLink}>
          {t("next")}
        </Link>
      )}
    </nav>
  );
}

/** The user's saved filters, newest first, each with a link that opens it in База. */
export function SavedFiltersScreen({
  result,
  cursor,
  timeZone,
}: {
  result: ListResult;
  /** The page's cursor; none on the first page. */
  cursor: string | undefined;
  /** The user's IANA zone, in which dates are shown. */
  timeZone: string;
}) {
  const t = useTranslations("SavedFilters");
  if (!result.ok) {
    return (
      <div className="flex flex-col gap-2">
        <FormMessage tone="error">{t(`errors.${result.error}`)}</FormMessage>
        {result.error === "link" && <Pager cursor={cursor} nextCursor={null} />}
      </div>
    );
  }
  const { filters, nextCursor } = result.page;
  if (filters.length === 0 && cursor === undefined) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm">{t("empty")}</p>
        <Link href={BAZA_PATH} className={pageLink}>
          {t("toBaza")}
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <ul aria-label={t("listLabel")} className="flex flex-col gap-3">
        {filters.map((filter) => (
          <FilterItem key={filter.id} filter={filter} timeZone={timeZone} />
        ))}
      </ul>
      <Pager cursor={cursor} nextCursor={nextCursor} />
    </div>
  );
}

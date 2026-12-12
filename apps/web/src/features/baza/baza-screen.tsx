import type { MatchGridPage } from "@smart-bet/contracts";
import { FormMessage } from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { SearchResult } from "./api.ts";
import { BazaGrid } from "./baza-grid.tsx";
import type { PeriodDays } from "./period.ts";
import { type BazaSearch, bazaHref, pageLinksOf, refusalsOf } from "./view.ts";

const pageLink = buttonVariants({ variant: "outline", size: "sm" });
const NO_COLUMN_ERRORS = {};

/**
 * Pages by the API's cursors: back to the first page, to the previous one, or on to the next.
 * Each is a new history entry, so the browser's Back returns to the page before; the grid then
 * brings its top row into view (BazaGrid).
 */
function Pager({ search, page }: { search: BazaSearch; page: MatchGridPage | null }) {
  const t = useTranslations("Baza");
  const tGrid = useTranslations("DataGrid");
  const links = pageLinksOf(search, page);
  const shown = (["first", "previous", "next"] as const).flatMap((key) => {
    const to = links[key];
    return to === null ? [] : [{ key, to }];
  });
  const info = page?.pageInfo;
  const status =
    info &&
    (info.currentPage === null
      ? t("pages.changed", { count: info.totalPages })
      : tGrid("pageStatus", { page: info.currentPage, count: info.totalPages }));
  if (!status && shown.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {status && <p className="text-sm tabular-nums">{status}</p>}
      {shown.length > 0 && (
        <nav aria-label={t("pages.label")} className="flex flex-wrap gap-2">
          {shown.map(({ key, to }) => (
            <Link key={key} href={bazaHref(to)} scroll={false} className={pageLink}>
              {t(`pages.${key}`)}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

export function BazaScreen({
  result,
  search,
  period,
  timeZone,
  trackFilterApplications,
}: {
  result: SearchResult;
  search: BazaSearch;
  /** The days the search's period covers as the page was read; null without a period. */
  period: PeriodDays | null;
  /** The user's IANA zone, in which times are shown. */
  timeZone: string;
  trackFilterApplications: boolean;
}) {
  const t = useTranslations("Baza");
  const refused = !result.ok && result.error === "invalid" ? refusalsOf(result.fields) : null;
  const page = result.ok ? result.page : null;
  return (
    <div className="flex flex-col gap-4">
      {!result.ok && result.error !== "invalid" && (
        <FormMessage tone="error">{t(`errors.${result.error}`)}</FormMessage>
      )}
      {refused?.others.map((key) => (
        <FormMessage key={key} tone="error">
          {t(`errors.${key}`)}
        </FormMessage>
      ))}
      <BazaGrid
        rows={page?.rows ?? []}
        search={search}
        period={period}
        timeZone={timeZone}
        columnErrors={refused?.columns ?? NO_COLUMN_ERRORS}
        trackFilterApplications={trackFilterApplications}
        pageAsOf={page?.asOf ?? null}
      />
      <Pager search={search} page={page} />
    </div>
  );
}

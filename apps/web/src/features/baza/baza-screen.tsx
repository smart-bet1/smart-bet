import type { MatchGridPage } from "@smart-bet/contracts";
import { FormMessage } from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { SearchResult } from "./api.ts";
import { BazaGrid } from "./baza-grid.tsx";
import { type BazaSearch, bazaHref, filtersOf, isLaterPage, refusalsOf } from "./view.ts";

const pageLink = buttonVariants({ variant: "outline", size: "sm" });
const NO_COLUMN_ERRORS = {};

/**
 * Pages by the API's cursors: back to the first page, to the previous one, or on to the next.
 * Each is a new history entry, so the browser's Back returns to the page before; the grid then
 * brings its top row into view (BazaGrid).
 */
function Pager({ search, page }: { search: BazaSearch; page: MatchGridPage | null }) {
  const t = useTranslations("Baza");
  const nextCursor = page?.nextCursor ?? null;
  const prevCursor = page?.prevCursor ?? null;
  // A link to a later page that shows nothing, or was refused, still leads back to the start.
  const first =
    isLaterPage(search) && (prevCursor !== null || page === null || page.rows.length === 0);
  if (!first && prevCursor === null && nextCursor === null) return null;
  const filters = filtersOf(search);
  return (
    <nav aria-label={t("pages.label")} className="flex gap-2">
      {first && (
        <Link href={bazaHref(filters)} scroll={false} className={pageLink}>
          {t("pages.first")}
        </Link>
      )}
      {prevCursor !== null && (
        <Link
          href={bazaHref({ ...filters, before: prevCursor })}
          scroll={false}
          className={pageLink}
        >
          {t("pages.previous")}
        </Link>
      )}
      {nextCursor !== null && (
        <Link
          href={bazaHref({ ...filters, cursor: nextCursor })}
          scroll={false}
          className={pageLink}
        >
          {t("pages.next")}
        </Link>
      )}
    </nav>
  );
}

export function BazaScreen({
  result,
  search,
  timeZone,
  trackFilterApplications,
}: {
  result: SearchResult;
  search: BazaSearch;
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
        timeZone={timeZone}
        columnErrors={refused?.columns ?? NO_COLUMN_ERRORS}
        trackFilterApplications={trackFilterApplications}
        pageAsOf={page?.asOf ?? null}
      />
      <Pager search={search} page={page} />
    </div>
  );
}

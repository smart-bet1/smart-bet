import { FormMessage } from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { formatDateTimeWithZone } from "../../i18n/format.ts";
import type { SearchResult } from "./api.ts";
import { BazaGrid } from "./baza-grid.tsx";
import { type BazaSearch, bazaHref, filtersOf, refusalsOf } from "./view.ts";

const pageLink = buttonVariants({ variant: "outline", size: "sm" });
const NO_COLUMN_ERRORS = {};

/** Pages by the API's cursor: back to the first page, or on to the next one. */
function Pager({ search, nextCursor }: { search: BazaSearch; nextCursor: string | null }) {
  const t = useTranslations("Baza");
  if (search.cursor === undefined && nextCursor === null) return null;
  const filters = filtersOf(search);
  return (
    <nav aria-label={t("pages.label")} className="flex gap-2">
      {search.cursor !== undefined && (
        <Link href={bazaHref(filters)} className={pageLink}>
          {t("pages.first")}
        </Link>
      )}
      {nextCursor !== null && (
        <Link href={bazaHref({ ...filters, cursor: nextCursor })} className={pageLink}>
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
}: {
  result: SearchResult;
  search: BazaSearch;
  /** The user's IANA zone, in which times are shown. */
  timeZone: string;
}) {
  const t = useTranslations("Baza");
  const refused = !result.ok && result.error === "invalid" ? refusalsOf(result.fields) : null;
  const page = result.ok ? result.page : null;
  return (
    <div className="flex flex-col gap-4">
      {page && (
        <p className="text-muted-foreground text-sm">
          <time dateTime={page.asOf}>
            {t("asOf", {
              dateTime: formatDateTimeWithZone(page.asOf, { locale: "ru", timeZone }),
            })}
          </time>
        </p>
      )}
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
      />
      <Pager search={search} nextCursor={page?.nextCursor ?? null} />
    </div>
  );
}

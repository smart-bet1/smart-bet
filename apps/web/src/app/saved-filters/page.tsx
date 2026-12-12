import { apiRequest } from "@smart-bet/web-platform/server";
import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { webConfig } from "../../config.ts";
import { requireActiveAccount } from "../../features/access/session.ts";
import { listSavedFilters } from "../../features/saved-filters/api.ts";
import { SavedFiltersScreen } from "../../features/saved-filters/saved-filters-screen.tsx";
import { cursorFrom, SAVED_FILTERS_HEADING_ID } from "../../features/saved-filters/view.ts";
import { requireWebFlag } from "../../flags.ts";
import { requestTimeZone } from "../../lib/request-time-zone.ts";
import { TimeZoneCookie } from "../../lib/time-zone-cookie.tsx";
import { AppHeader } from "../app-header.tsx";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("SavedFilters");
  return { title: t("title") };
}

// "Мои фильтры": the user's saved База filters, newest first, paged by the API's cursor in the
// URL. Each is renamed or deleted in place, or opened in База.
export default async function SavedFiltersPage({ searchParams }: PageProps<"/saved-filters">) {
  // Flags are read per request, never at build time.
  await connection();
  await requireWebFlag("savedFilters");
  // Every filter opens in База, and the API serves saved filters only while it is on.
  await requireWebFlag("matchGrid");
  await requireWebFlag("accounts");
  await requireActiveAccount();
  const cursor = cursorFrom(await searchParams);
  const { apiUrl, clientIp } = webConfig();
  // Dates are shown, and saved kickoff ranges read as days, in the browser's zone; UTC until the
  // browser has told it (TimeZoneCookie), or without JS.
  const [result, t, timeZone] = await Promise.all([
    listSavedFilters(cursor, { apiUrl, request: await apiRequest(clientIp) }),
    getTranslations("SavedFilters"),
    requestTimeZone(),
  ]);
  return (
    <>
      <AppHeader current="savedFilters" />
      <main className="flex flex-col gap-4 p-6">
        {/* Focusable from script only: focus lands here once a deleted filter leaves the list. */}
        <h1
          id={SAVED_FILTERS_HEADING_ID}
          tabIndex={-1}
          className="font-semibold text-2xl outline-none"
        >
          {t("title")}
        </h1>
        <SavedFiltersScreen result={result} cursor={cursor} timeZone={timeZone} />
        <TimeZoneCookie />
      </main>
    </>
  );
}

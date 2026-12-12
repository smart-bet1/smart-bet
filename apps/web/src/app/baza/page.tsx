import { apiRequest } from "@smart-bet/web-platform/server";
import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { webConfig } from "../../config.ts";
import { requireActiveAccount } from "../../features/access/session.ts";
import { searchMatches, summarizeMatches } from "../../features/baza/api.ts";
import { AsOfLine } from "../../features/baza/as-of-line.tsx";
import { BazaScreen } from "../../features/baza/baza-screen.tsx";
import { BazaSummary } from "../../features/baza/baza-summary.tsx";
import { SaveFilter } from "../../features/baza/save-filter.tsx";
import {
  bazaHref,
  bazaSearchFrom,
  filtersOf,
  periodDaysOf,
  resolvedSearchOf,
  summarySearchOf,
} from "../../features/baza/view.ts";
import { isWebFlagOn, requireWebFlag } from "../../flags.ts";
import { requestTimeZone } from "../../lib/request-time-zone.ts";
import { TimeZoneCookie } from "../../lib/time-zone-cookie.tsx";
import { AppHeader } from "../app-header.tsx";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Baza");
  return { title: t("title") };
}

// База: settled matches with their odds as of a moment. Filters and the page's cursor are in the
// URL, so a reload or a shared link shows the same view. Above the grid, the summary of every match
// the filters match, with the equity curve of the outcome the URL names.
export default async function BazaPage({ searchParams }: PageProps<"/baza">) {
  // Flags are read per request, never at build time.
  await connection();
  await requireWebFlag("matchGrid");
  await requireWebFlag("accounts");
  await requireActiveAccount();
  const params = await searchParams;
  const search = bazaSearchFrom(params);
  const { apiUrl, clientIp } = webConfig();
  // Kickoffs are shown, and the date filter's days read, in the browser's zone; UTC until the
  // browser has told it (TimeZoneCookie), or without JS.
  const timeZone = await requestTimeZone();
  const deps = { apiUrl, request: await apiRequest(clientIp), timeZone };
  // A rolling period covers the days through today in the user's zone, or through the day of the
  // moment the URL pins, so a pinned link shows the same matches on any day.
  const now = Date.now();
  const period = periodDaysOf(search, timeZone, now);
  const sent = resolvedSearchOf(search, timeZone, now);
  const [result, t, canSave, trackFilterApplications] = await Promise.all([
    searchMatches(sent, deps),
    getTranslations("Baza"),
    isWebFlagOn("savedFilters"),
    isWebFlagOn("betaOverview"),
  ]);
  // After the page, not beside it: read as of the page's moment, the summary covers the same
  // matches. A moment picked here could be ahead of the API's clock, which refuses a future asOf.
  // Its own result: when it fails, the grid still shows. No page, no summary: the grid's message
  // already says why.
  const summary = result.ok
    ? await summarizeMatches(summarySearchOf(sent, result.page.asOf), deps)
    : null;
  return (
    <>
      <AppHeader current="baza" />
      <main className="flex flex-col gap-4 p-6">
        <h1 className="font-semibold text-2xl">{t("title")}</h1>
        {/* Only filters the API took can be saved; refused ones are shown by the grid. */}
        {result.ok && canSave && (
          // Keyed by the search: another search starts with no message from the last save.
          <SaveFilter key={bazaHref(filtersOf(search))} search={filtersOf(search)} />
        )}
        {/* One line for the summary and the grid: both are read as of the page's moment. */}
        {result.ok && <AsOfLine asOf={result.page.asOf} timeZone={timeZone} />}
        {summary && result.ok && (
          <BazaSummary
            result={summary}
            search={search}
            pageAsOf={result.page.asOf}
            timeZone={timeZone}
          />
        )}
        <BazaScreen
          result={result}
          search={search}
          period={period}
          timeZone={timeZone}
          trackFilterApplications={trackFilterApplications}
        />
        <TimeZoneCookie />
      </main>
    </>
  );
}

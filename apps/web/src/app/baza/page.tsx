import { apiRequest } from "@smart-bet/web-platform/server";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { webConfig } from "../../config.ts";
import { requireActiveAccount } from "../../features/access/session.ts";
import { searchMatches, summarizeMatches } from "../../features/baza/api.ts";
import { BazaScreen } from "../../features/baza/baza-screen.tsx";
import { BazaSummary } from "../../features/baza/baza-summary.tsx";
import { bazaSearchFrom } from "../../features/baza/view.ts";
import { requireWebFlag } from "../../flags.ts";

// База: settled matches with their odds as of a moment. Filters and the page's cursor are in the
// URL, so a reload or a shared link shows the same view. Above the grid, the summary of every match
// the filters match, with the equity curve of the outcome the URL names.
export default async function BazaPage({ searchParams }: PageProps<"/baza">) {
  // Flags are read per request, never at build time.
  await connection();
  await requireWebFlag("matchGrid");
  await requireWebFlag("accounts");
  await requireActiveAccount();
  const search = bazaSearchFrom(await searchParams);
  const { apiUrl, clientIp } = webConfig();
  const deps = { apiUrl, request: await apiRequest(clientIp) };
  // The summary is its own call: when it fails, the grid still shows, and the other way round.
  const [result, summary, t] = await Promise.all([
    searchMatches(search, deps),
    summarizeMatches(search, deps),
    getTranslations("Baza"),
  ]);
  return (
    <main className="flex flex-col gap-4 p-6">
      <h1 className="font-semibold text-2xl">{t("title")}</h1>
      <BazaSummary result={summary} search={search} />
      <BazaScreen result={result} search={search} />
    </main>
  );
}

import { FormMessage } from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import { apiRequest } from "@smart-bet/web-platform/server";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { adminConfig } from "../../config.ts";
import { requireAdmin } from "../../features/access/admin-gate.ts";
import { listAudit } from "../../features/audit/api.ts";
import { AuditScreen } from "../../features/audit/audit-screen.tsx";
import { auditSearchFrom, filtersOf } from "../../features/audit/view.ts";
import { requireFlag } from "../../flags.ts";

const pageLink = buttonVariants({ variant: "outline", size: "sm" });

// The audit log, read-only. Filters and the cursor of the next page are in the URL, so a page
// can be reloaded and linked to.
export default async function AuditPage({ searchParams }: PageProps<"/audit">) {
  await requireAdmin();
  await requireFlag("accounts");
  const search = auditSearchFrom(await searchParams);
  const filters = filtersOf(search);
  const { apiUrl, clientIp } = adminConfig();
  const [result, t] = await Promise.all([
    listAudit(search, { apiUrl, request: await apiRequest(clientIp) }),
    getTranslations("Audit"),
  ]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-[1700px] flex-col gap-4 bg-background p-6 text-foreground">
      <nav className="text-sm">
        <Link href="/" className="text-muted-foreground hover:underline">
          {t("back")}
        </Link>
      </nav>
      <h1 className="font-semibold text-xl">{t("title")}</h1>
      <AuditScreen records={result.ok ? result.page.records : null} search={search} />
      {!result.ok && <FormMessage tone="error">{t(`errors.${result.error}`)}</FormMessage>}
      {(search.cursor !== undefined || (result.ok && result.page.nextCursor !== null)) && (
        <nav aria-label={t("pages.label")} className="flex gap-2">
          {search.cursor !== undefined && (
            <Link href={{ pathname: "/audit", query: filters }} className={pageLink}>
              {t("pages.first")}
            </Link>
          )}
          {result.ok && result.page.nextCursor !== null && (
            <Link
              href={{ pathname: "/audit", query: { ...filters, cursor: result.page.nextCursor } }}
              className={pageLink}
            >
              {t("pages.next")}
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}

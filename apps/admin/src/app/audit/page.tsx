import { FormMessage } from "@smart-bet/ui";
import { apiRequest } from "@smart-bet/web-platform/server";
import { getTranslations } from "next-intl/server";
import { adminConfig } from "../../config.ts";
import { requireAdmin } from "../../features/access/admin-gate.ts";
import { listAudit } from "../../features/audit/api.ts";
import { AuditScreen } from "../../features/audit/audit-screen.tsx";
import { auditSearchFrom, filtersOf } from "../../features/audit/view.ts";
import { requireFlag } from "../../flags.ts";
import { AdminPage } from "../../lib/admin-page.tsx";
import { CursorPager } from "../../lib/cursor-pager.tsx";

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
    <AdminPage title={t("title")} back={{ href: "/", label: t("back") }}>
      <AuditScreen records={result.ok ? result.page.records : null} search={search} />
      {!result.ok && <FormMessage tone="error">{t(`errors.${result.error}`)}</FormMessage>}
      <CursorPager
        pathname="/audit"
        filters={filters}
        cursor={search.cursor}
        nextCursor={result.ok ? result.page.nextCursor : null}
        labels={{ nav: t("pages.label"), first: t("pages.first"), next: t("pages.next") }}
      />
    </AdminPage>
  );
}

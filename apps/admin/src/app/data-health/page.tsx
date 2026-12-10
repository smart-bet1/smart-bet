import { FormMessage } from "@smart-bet/ui";
import { apiRequest } from "@smart-bet/web-platform/server";
import { getTranslations } from "next-intl/server";
import { adminConfig } from "../../config.ts";
import { requireAdmin } from "../../features/access/admin-gate.ts";
import { getDataHealth } from "../../features/data-health/api.ts";
import { DataHealthScreen } from "../../features/data-health/data-health-screen.tsx";
import { requireFlag } from "../../flags.ts";
import { AdminPage } from "../../lib/admin-page.tsx";

// Data health: the state of the data jobs, what the tables hold and how the import went. Read
// on every render, so a reload shows the current state.
export default async function DataHealthPage() {
  await requireAdmin();
  await requireFlag("accounts");
  const { apiUrl, clientIp } = adminConfig();
  const [result, t] = await Promise.all([
    getDataHealth({ apiUrl, request: await apiRequest(clientIp) }),
    getTranslations("DataHealth"),
  ]);
  return (
    <AdminPage title={t("title")} back={{ href: "/", label: t("back") }}>
      {result.ok ? (
        <DataHealthScreen report={result.report} />
      ) : (
        <FormMessage tone="error">{t(`errors.${result.error}`)}</FormMessage>
      )}
    </AdminPage>
  );
}

import { FormMessage } from "@smart-bet/ui";
import { apiRequest } from "@smart-bet/web-platform/server";
import { getTranslations } from "next-intl/server";
import { adminConfig } from "../../../config.ts";
import { requireAdmin } from "../../../features/access/admin-gate.ts";
import { getFeedbackReport } from "../../../features/feedback/api.ts";
import { FeedbackReportView } from "../../../features/feedback/feedback-report.tsx";
import { requireFlag } from "../../../flags.ts";
import { formatInstant } from "../../../i18n/format.ts";
import { AdminPage } from "../../../lib/admin-page.tsx";

// One feedback report: its text, the context to rebuild the tester's view and its status.
export default async function FeedbackReportPage({ params }: PageProps<"/feedback/[id]">) {
  await requireAdmin();
  await requireFlag("accounts");
  const { id } = await params;
  const { apiUrl, clientIp } = adminConfig();
  const [result, t] = await Promise.all([
    getFeedbackReport(id, { apiUrl, request: await apiRequest(clientIp) }),
    getTranslations("Feedback"),
  ]);
  return (
    <AdminPage
      title={
        result.ok
          ? t("report.title", { createdAt: formatInstant(result.report.createdAt) })
          : t("title")
      }
      back={{ href: "/feedback", label: t("report.back") }}
      width="detail"
    >
      {result.ok ? (
        <FeedbackReportView report={result.report} />
      ) : (
        <FormMessage tone="error">{t(`errors.${result.error}`)}</FormMessage>
      )}
    </AdminPage>
  );
}

import { FormMessage } from "@smart-bet/ui";
import { apiRequest } from "@smart-bet/web-platform/server";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { adminConfig } from "../../../config.ts";
import { requireAdmin } from "../../../features/access/admin-gate.ts";
import { getFeedbackReport } from "../../../features/feedback/api.ts";
import { FeedbackReportView } from "../../../features/feedback/feedback-report.tsx";
import { requireFlag } from "../../../flags.ts";
import { formatInstant } from "../../../i18n/format.ts";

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
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 bg-background p-6 text-foreground">
      <nav className="text-sm">
        <Link href="/feedback" className="text-muted-foreground hover:underline">
          {t("report.back")}
        </Link>
      </nav>
      <h1 className="font-semibold text-xl">
        {result.ok
          ? t("report.title", { createdAt: formatInstant(result.report.createdAt) })
          : t("title")}
      </h1>
      {result.ok ? (
        <FeedbackReportView report={result.report} />
      ) : (
        <FormMessage tone="error">{t(`errors.${result.error}`)}</FormMessage>
      )}
    </main>
  );
}

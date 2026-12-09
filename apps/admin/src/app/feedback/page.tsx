import { FormMessage } from "@smart-bet/ui";
import { apiRequest } from "@smart-bet/web-platform/server";
import { getTranslations } from "next-intl/server";
import { adminConfig } from "../../config.ts";
import { requireAdmin } from "../../features/access/admin-gate.ts";
import { listFeedback } from "../../features/feedback/api.ts";
import { FeedbackScreen } from "../../features/feedback/feedback-screen.tsx";
import { feedbackSearchFrom, filtersOf } from "../../features/feedback/view.ts";
import { requireFlag } from "../../flags.ts";
import { AdminPage } from "../../lib/admin-page.tsx";
import { CursorPager } from "../../lib/cursor-pager.tsx";

// The feedback inbox. Filters and the cursor of the next page are in the URL, so a page can be
// reloaded and linked to.
export default async function FeedbackPage({ searchParams }: PageProps<"/feedback">) {
  await requireAdmin();
  await requireFlag("accounts");
  const search = feedbackSearchFrom(await searchParams);
  const filters = filtersOf(search);
  const { apiUrl, clientIp } = adminConfig();
  const [result, t] = await Promise.all([
    listFeedback(search, { apiUrl, request: await apiRequest(clientIp) }),
    getTranslations("Feedback"),
  ]);
  return (
    <AdminPage title={t("title")} back={{ href: "/", label: t("back") }}>
      <FeedbackScreen reports={result.ok ? result.page.reports : null} search={search} />
      {!result.ok && <FormMessage tone="error">{t(`errors.${result.error}`)}</FormMessage>}
      <CursorPager
        pathname="/feedback"
        filters={filters}
        cursor={search.cursor}
        nextCursor={result.ok ? result.page.nextCursor : null}
        labels={{ nav: t("pages.label"), first: t("pages.first"), next: t("pages.next") }}
      />
    </AdminPage>
  );
}

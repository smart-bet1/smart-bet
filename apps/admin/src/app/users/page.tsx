import { FormMessage } from "@smart-bet/ui";
import { apiRequest } from "@smart-bet/web-platform/server";
import { getTranslations } from "next-intl/server";
import { adminConfig } from "../../config.ts";
import { requireAdmin } from "../../features/access/admin-gate.ts";
import { listUsers } from "../../features/users/api.ts";
import { UsersScreen } from "../../features/users/users-screen.tsx";
import { todayUtc } from "../../features/users/view.ts";
import { requireFlag } from "../../flags.ts";
import { AdminPage } from "../../lib/admin-page.tsx";
import { CursorPager } from "../../lib/cursor-pager.tsx";

// Beta access: invites, last days of access and their ends. Cursor pages, newest first: the
// cursor of the next page is in the URL, so a page can be reloaded and linked to.
export default async function UsersPage({ searchParams }: PageProps<"/users">) {
  await requireAdmin();
  await requireFlag("accounts");
  const { cursor } = await searchParams;
  const after = typeof cursor === "string" ? cursor : undefined;
  const { apiUrl, clientIp } = adminConfig();
  const [result, t] = await Promise.all([
    listUsers(after, { apiUrl, request: await apiRequest(clientIp) }),
    getTranslations("Users"),
  ]);
  return (
    <AdminPage title={t("title")} back={{ href: "/", label: t("back") }}>
      {result.ok ? (
        <UsersScreen rows={result.page.users} today={todayUtc(new Date())} />
      ) : (
        <FormMessage tone="error">
          {result.error === "invalid" ? t("list.invalidCursor") : t(`errors.${result.error}`)}
        </FormMessage>
      )}
      <CursorPager
        pathname="/users"
        cursor={after}
        nextCursor={result.ok ? result.page.nextCursor : null}
        labels={{ nav: t("pages.label"), first: t("pages.first"), next: t("pages.next") }}
      />
    </AdminPage>
  );
}

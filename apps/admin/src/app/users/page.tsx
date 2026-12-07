import { FormMessage } from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import { apiRequest } from "@smart-bet/web-platform/server";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { adminConfig } from "../../config.ts";
import { requireAdmin } from "../../features/access/admin-gate.ts";
import { listUsers } from "../../features/users/api.ts";
import { UsersScreen } from "../../features/users/users-screen.tsx";
import { todayUtc } from "../../features/users/view.ts";
import { requireFlag } from "../../flags.ts";

const pageLink = buttonVariants({ variant: "outline", size: "sm" });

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
    <main className="mx-auto flex min-h-dvh max-w-[1700px] flex-col gap-4 bg-background p-6 text-foreground">
      <nav className="text-sm">
        <Link href="/" className="text-muted-foreground hover:underline">
          {t("back")}
        </Link>
      </nav>
      <h1 className="font-semibold text-xl">{t("title")}</h1>
      {result.ok ? (
        <UsersScreen rows={result.page.users} today={todayUtc(new Date())} />
      ) : (
        <FormMessage tone="error">
          {result.error === "invalid" ? t("list.invalidCursor") : t(`errors.${result.error}`)}
        </FormMessage>
      )}
      {(after !== undefined || (result.ok && result.page.nextCursor !== null)) && (
        <nav aria-label={t("pages.label")} className="flex gap-2">
          {after !== undefined && (
            <Link href="/users" className={pageLink}>
              {t("pages.first")}
            </Link>
          )}
          {result.ok && result.page.nextCursor !== null && (
            <Link
              href={{ pathname: "/users", query: { cursor: result.page.nextCursor } }}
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

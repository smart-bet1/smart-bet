import { FormMessage } from "@smart-bet/ui";
import { apiRequest } from "@smart-bet/web-platform/server";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { adminConfig } from "../config.ts";
import { requireAdmin } from "../features/access/admin-gate.ts";
import { getSession } from "../features/access/session.ts";
import { SignOutButton } from "../features/access/sign-out-button.tsx";
import { getBetaOverview } from "../features/beta-overview/api.ts";
import { BetaOverviewCards } from "../features/beta-overview/cards.tsx";
import { isFlagOn } from "../flags.ts";

export default async function AdminHomePage() {
  await requireAdmin();
  const [session, t, accounts] = await Promise.all([
    getSession(),
    getTranslations("AdminHome"),
    isFlagOn("accounts"),
  ]);
  const overview = accounts && (await isFlagOn("betaOverview")) ? await loadOverview() : null;
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 bg-background p-6 text-foreground">
      <h1 className="font-semibold text-xl">{t("title")}</h1>
      {session && <p className="text-sm">{t("signedInAs", { email: session.user.email })}</p>}
      {overview?.ok && (
        <BetaOverviewCards
          overview={overview.data}
          links={{
            freshness: "/data-health",
            signedIn: "/users",
            pendingInvites: "/users",
            newFeedback: "/feedback?status=new",
          }}
        />
      )}
      {overview && !overview.ok && (
        <FormMessage tone="error">{t(`overviewErrors.${overview.error}`)}</FormMessage>
      )}
      {accounts && (
        <nav aria-label={t("navigation")} className="flex flex-col gap-2">
          <Link href="/users" className="text-sm underline underline-offset-4">
            {t("usersLink")}
          </Link>
          <Link href="/audit" className="text-sm underline underline-offset-4">
            {t("auditLink")}
          </Link>
          <Link href="/feedback" className="text-sm underline underline-offset-4">
            {t("feedbackLink")}
          </Link>
          <Link href="/data-health" className="text-sm underline underline-offset-4">
            {t("dataHealthLink")}
          </Link>
        </nav>
      )}
      <div className="w-fit">
        <SignOutButton />
      </div>
    </main>
  );
}

async function loadOverview() {
  const { apiUrl, clientIp } = adminConfig();
  return getBetaOverview({ apiUrl, request: await apiRequest(clientIp) });
}

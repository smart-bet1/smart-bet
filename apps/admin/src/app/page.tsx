import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireAdmin } from "../features/access/admin-gate.ts";
import { getSession } from "../features/access/session.ts";
import { SignOutButton } from "../features/access/sign-out-button.tsx";
import { isFlagOn } from "../flags.ts";

export default async function AdminHomePage() {
  await requireAdmin();
  const [session, t, accounts] = await Promise.all([
    getSession(),
    getTranslations("AdminHome"),
    isFlagOn("accounts"),
  ]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 bg-background p-6 text-foreground">
      <h1 className="font-semibold text-xl">{t("title")}</h1>
      {session && <p className="text-sm">{t("signedInAs", { email: session.user.email })}</p>}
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

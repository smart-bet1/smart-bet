import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AccountActions } from "../../../features/access/account-actions.tsx";
import { requireActiveAccount } from "../../../features/access/session.ts";
import { AppHeader } from "../../app-header.tsx";

// Named as in the header link that opens it.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AppHeader");
  return { title: t("links.account") };
}

export default async function AccountPage() {
  const session = await requireActiveAccount();
  const t = await getTranslations("Access");
  return (
    <>
      <AppHeader current="account" />
      <main className="flex flex-col gap-4 p-6">
        <h1 className="font-semibold text-2xl">{t("account.title")}</h1>
        <p className="text-sm">{t("account.signedInAs", { email: session.user.email })}</p>
        <div className="w-full max-w-sm">
          <AccountActions withSignOut={false} />
        </div>
      </main>
    </>
  );
}

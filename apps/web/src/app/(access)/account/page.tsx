import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AccountActions } from "../../../features/access/account-actions.tsx";
import { AuthCard } from "../../../features/access/auth-card.tsx";
import { getSession } from "../../../features/access/session.ts";

export default async function AccountPage() {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  const t = await getTranslations("Access");
  return (
    <AuthCard title={t("account.title")}>
      <p className="mb-4 text-sm">{t("account.signedInAs", { email: session.user.email })}</p>
      <AccountActions />
    </AuthCard>
  );
}

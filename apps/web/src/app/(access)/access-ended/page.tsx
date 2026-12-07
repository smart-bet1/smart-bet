import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AccountActions } from "../../../features/access/account-actions.tsx";
import { AuthCard } from "../../../features/access/auth-card.tsx";
import { getEntitlements } from "../../../features/access/session.ts";

// Shown instead of every signed-in page once the API says the user's access has ended.
export default async function AccessEndedPage() {
  const entitlements = await getEntitlements();
  if (!entitlements) redirect("/sign-in");
  if (entitlements.features.data) redirect("/account");
  const t = await getTranslations("Access");
  return (
    <AuthCard title={t("accessEnded.title")}>
      <p className="mb-4 text-sm">{t("accessEnded.text")}</p>
      <AccountActions />
    </AuthCard>
  );
}

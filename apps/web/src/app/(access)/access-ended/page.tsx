import { AuthCard } from "@smart-bet/ui";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AccountActions } from "../../../features/access/account-actions.tsx";
import { getEntitlements } from "../../../features/access/session.ts";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Access");
  return { title: t("accessEnded.title") };
}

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

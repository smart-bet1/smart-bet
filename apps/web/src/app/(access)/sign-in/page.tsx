import { AuthCard } from "@smart-bet/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SignInForm } from "../../../features/access/sign-in-form.tsx";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Access");
  return { title: t("signIn.title") };
}

export default async function SignInPage() {
  const t = await getTranslations("Access");
  return (
    <AuthCard title={t("signIn.title")}>
      <SignInForm />
    </AuthCard>
  );
}

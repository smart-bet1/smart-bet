import { AuthCard } from "@smart-bet/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ForgotPasswordForm } from "../../../features/access/forgot-password-form.tsx";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Access");
  return { title: t("forgotPassword.title") };
}

export default async function ForgotPasswordPage() {
  const t = await getTranslations("Access");
  return (
    <AuthCard title={t("forgotPassword.title")}>
      <ForgotPasswordForm />
    </AuthCard>
  );
}

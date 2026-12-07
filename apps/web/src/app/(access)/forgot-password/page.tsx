import { getTranslations } from "next-intl/server";
import { AuthCard } from "../../../features/access/auth-card.tsx";
import { ForgotPasswordForm } from "../../../features/access/forgot-password-form.tsx";

export default async function ForgotPasswordPage() {
  const t = await getTranslations("Access");
  return (
    <AuthCard title={t("forgotPassword.title")}>
      <ForgotPasswordForm />
    </AuthCard>
  );
}

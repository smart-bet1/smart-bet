import { getTranslations } from "next-intl/server";
import { AuthCard } from "../../../features/access/auth-card.tsx";
import { SignInForm } from "../../../features/access/sign-in-form.tsx";

export default async function SignInPage() {
  const t = await getTranslations("Access");
  return (
    <AuthCard title={t("signIn.title")}>
      <SignInForm />
    </AuthCard>
  );
}

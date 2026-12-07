import { getTranslations } from "next-intl/server";
import { AuthCard } from "../../../features/access/auth-card.tsx";
import { FormMessage } from "../../../features/access/form-parts.tsx";
import { ResetPasswordForm } from "../../../features/access/reset-password-form.tsx";
import { tokenFrom } from "../token.ts";

type Props = { searchParams: Promise<{ token?: string | string[] }> };

export default async function ResetPasswordPage({ searchParams }: Props) {
  const t = await getTranslations("Access");
  const token = tokenFrom((await searchParams).token);
  return (
    <AuthCard title={t("resetPassword.title")}>
      {token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <FormMessage tone="error">{t("errors.resetLinkInvalid")}</FormMessage>
      )}
    </AuthCard>
  );
}

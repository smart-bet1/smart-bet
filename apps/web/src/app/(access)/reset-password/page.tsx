import { AuthCard, FormMessage } from "@smart-bet/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ResetPasswordForm } from "../../../features/access/reset-password-form.tsx";
import { tokenFrom } from "../token.ts";

type Props = { searchParams: Promise<{ token?: string | string[] }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Access");
  return { title: t("resetPassword.title") };
}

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

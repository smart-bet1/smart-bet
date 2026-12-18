import { AuthCard, FormMessage } from "@smart-bet/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { InviteForm } from "../../../features/access/invite-form.tsx";
import { tokenFrom } from "../token.ts";

type Props = { searchParams: Promise<{ token?: string | string[] }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Access");
  return { title: t("invite.title") };
}

export default async function InvitePage({ searchParams }: Props) {
  const t = await getTranslations("Access");
  const token = tokenFrom((await searchParams).token);
  return (
    <AuthCard title={t("invite.title")}>
      {token ? (
        <InviteForm token={token} />
      ) : (
        <FormMessage tone="error">{t("errors.inviteInvalid")}</FormMessage>
      )}
    </AuthCard>
  );
}

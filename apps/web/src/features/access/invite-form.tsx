"use client";

import { Button } from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { postAuth } from "./client.ts";
import { Field, FormMessage } from "./form-parts.tsx";
import { useAuthForm } from "./use-auth-form.ts";

/** Creates the account an invite allows: the invited address and a new password. */
export function InviteForm({ token }: { token: string }) {
  const t = useTranslations("Access");
  const router = useRouter();
  const { state, onSubmit, pending } = useAuthForm(
    ({ email, password }) =>
      postAuth("sign-up/email", { email, password, name: "", inviteToken: token }),
    () => {
      router.replace("/account");
      router.refresh();
    },
  );
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <p className="text-muted-foreground text-sm">{t("invite.hint")}</p>
      <Field id="email" type="email" autoComplete="email" label={t("fields.email")} />
      <Field
        id="password"
        type="password"
        autoComplete="new-password"
        label={t("fields.newPassword")}
      />
      {state.status === "error" && (
        <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage>
      )}
      <Button type="submit" disabled={pending}>
        {t("invite.submit")}
      </Button>
    </form>
  );
}

"use client";

import { Button, Field, FormMessage } from "@smart-bet/ui";
import { postAuth } from "@smart-bet/web-platform";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { authErrorKey } from "./errors.ts";
import { passwordMismatch } from "./passwords.ts";
import { useAuthForm } from "./use-auth-form.ts";

/** Creates the account an invite allows: the invited address and a new password. */
export function InviteForm({ token }: { token: string }) {
  const t = useTranslations("Access");
  const router = useRouter();
  const { state, onSubmit, pending } = useAuthForm(
    async ({ email, password, confirmPassword }) => {
      const mismatch = passwordMismatch(password, confirmPassword);
      if (mismatch) return { ok: false, error: mismatch };
      return postAuth(
        "sign-up/email",
        { email, password, name: "", inviteToken: token },
        authErrorKey,
      );
    },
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
      <Field
        id="confirmPassword"
        type="password"
        autoComplete="new-password"
        label={t("fields.confirmPassword")}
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

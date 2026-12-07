"use client";

import { Button, Field, FormMessage } from "@smart-bet/ui";
import { postAuth } from "@smart-bet/web-platform";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { authErrorKey } from "./errors.ts";
import { useAuthForm } from "./use-auth-form.ts";

export function ForgotPasswordForm() {
  const t = useTranslations("Access");
  const { state, onSubmit, pending } = useAuthForm(({ email }) =>
    postAuth("request-password-reset", { email }, authErrorKey),
  );
  if (state.status === "done")
    // The same answer whether or not the address has an account.
    return <FormMessage tone="info">{t("forgotPassword.sent")}</FormMessage>;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field id="email" type="email" autoComplete="email" label={t("fields.email")} />
      {state.status === "error" && (
        <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage>
      )}
      <Button type="submit" disabled={pending}>
        {t("forgotPassword.submit")}
      </Button>
      <Link href="/sign-in" className="text-muted-foreground text-sm underline">
        {t("backToSignIn")}
      </Link>
    </form>
  );
}

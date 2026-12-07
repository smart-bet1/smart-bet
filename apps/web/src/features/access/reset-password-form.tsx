"use client";

import { Button } from "@smart-bet/ui";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { postAuth } from "./client.ts";
import { Field, FormMessage } from "./form-parts.tsx";
import { useAuthForm } from "./use-auth-form.ts";

export function ResetPasswordForm({ token }: { token: string }) {
  const t = useTranslations("Access");
  const { state, onSubmit, pending } = useAuthForm(({ password }) =>
    postAuth("reset-password", { token, newPassword: password }),
  );
  if (state.status === "done")
    return (
      <div className="flex flex-col gap-4">
        <FormMessage tone="info">{t("resetPassword.done")}</FormMessage>
        <Link href="/sign-in" className="text-sm underline">
          {t("backToSignIn")}
        </Link>
      </div>
    );
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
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
        {t("resetPassword.submit")}
      </Button>
    </form>
  );
}

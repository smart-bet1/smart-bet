"use client";

import { Button } from "@smart-bet/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { postAuth } from "./client.ts";
import { Field, FormMessage } from "./form-parts.tsx";
import { useAuthForm } from "./use-auth-form.ts";

export function SignInForm() {
  const t = useTranslations("Access");
  const router = useRouter();
  const { state, onSubmit, pending } = useAuthForm(
    ({ email, password }) => postAuth("sign-in/email", { email, password }),
    () => {
      router.replace("/account");
      router.refresh();
    },
  );
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field id="email" type="email" autoComplete="email" label={t("fields.email")} />
      <Field
        id="password"
        type="password"
        autoComplete="current-password"
        label={t("fields.password")}
      />
      {state.status === "error" && (
        <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage>
      )}
      <Button type="submit" disabled={pending}>
        {t("signIn.submit")}
      </Button>
      <Link href="/forgot-password" className="text-muted-foreground text-sm underline">
        {t("signIn.forgotPassword")}
      </Link>
    </form>
  );
}

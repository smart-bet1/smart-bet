"use client";

import { Button, Field, FormMessage } from "@smart-bet/ui";
import { postAuth } from "@smart-bet/web-platform";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { type AuthErrorKey, authErrorKey } from "./errors.ts";

export function SignInForm() {
  const t = useTranslations("Access");
  const router = useRouter();
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [pending, setPending] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    const result = await postAuth(
      "sign-in/email",
      {
        email: String(data.get("email") ?? ""),
        password: String(data.get("password") ?? ""),
      },
      authErrorKey,
    );
    setPending(false);
    if (!result.ok) return setError(result.error);
    // The home page runs the admin check, which refuses a user who is not an admin.
    router.replace("/");
    router.refresh();
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field id="email" type="email" autoComplete="email" label={t("fields.email")} />
      <Field
        id="password"
        type="password"
        autoComplete="current-password"
        label={t("fields.password")}
      />
      {error && <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>}
      <Button type="submit" disabled={pending}>
        {t("signIn.submit")}
      </Button>
    </form>
  );
}

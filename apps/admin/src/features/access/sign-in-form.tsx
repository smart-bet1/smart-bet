"use client";

import { Button, Field, FormMessage } from "@smart-bet/ui";
import { postAuth } from "@smart-bet/web-platform";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { type AuthErrorKey, authErrorKey } from "./errors.ts";

export function SignInForm() {
  const t = useTranslations("Access");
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
    if (!result.ok) {
      setPending(false);
      return setError(result.error);
    }
    // One full navigation, so the server renders the next page once and with the new cookie:
    // replace() plus refresh() could render a refused sign-in page twice, ending a session the
    // first render already ended, and the client router might replay "/" as a cached redirect.
    // The home page runs the admin check, which refuses a user who is not an admin.
    window.location.assign("/");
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

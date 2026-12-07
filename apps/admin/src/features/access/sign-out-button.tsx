"use client";

import { Button } from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { postAuth } from "./client.ts";
import type { AuthErrorKey } from "./errors.ts";
import { FormMessage } from "./form-parts.tsx";

/** Ends this admin session only; a session on the web origin is a separate one. */
export function SignOutButton() {
  const t = useTranslations("Access");
  const router = useRouter();
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [pending, setPending] = useState(false);

  const signOut = async () => {
    setPending(true);
    const result = await postAuth("sign-out");
    setPending(false);
    if (!result.ok) return setError(result.error);
    router.replace("/sign-in");
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-3">
      <Button variant="outline" disabled={pending} onClick={signOut}>
        {t("signOut")}
      </Button>
      {error && <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>}
    </div>
  );
}

"use client";

import { Button, FormMessage } from "@smart-bet/ui";
import { postAuth } from "@smart-bet/web-platform";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { type AuthErrorKey, authErrorKey } from "./errors.ts";

/** Sign out here, or end every session of the account on all devices. */
export function AccountActions() {
  const t = useTranslations("Access");
  const router = useRouter();
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [pending, setPending] = useState(false);

  const run = async (path: "sign-out" | "revoke-sessions") => {
    setPending(true);
    const result = await postAuth(path, {}, authErrorKey);
    setPending(false);
    if (!result.ok) return setError(result.error);
    router.replace("/sign-in");
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-3">
      <Button variant="outline" disabled={pending} onClick={() => run("sign-out")}>
        {t("account.signOut")}
      </Button>
      <Button variant="destructive" disabled={pending} onClick={() => run("revoke-sessions")}>
        {t("account.signOutEverywhere")}
      </Button>
      {error && <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>}
    </div>
  );
}

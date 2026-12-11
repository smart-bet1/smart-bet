"use client";

import { Button, FormMessage } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useEndSession } from "./use-end-session.ts";

/** Sign out here, or end every session of the account on all devices. */
export function AccountActions() {
  const t = useTranslations("Access");
  const { end, error, pending } = useEndSession();

  return (
    <div className="flex flex-col gap-3">
      <Button variant="outline" disabled={pending} onClick={() => end("sign-out")}>
        {t("account.signOut")}
      </Button>
      <Button variant="destructive" disabled={pending} onClick={() => end("revoke-sessions")}>
        {t("account.signOutEverywhere")}
      </Button>
      {error && <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>}
    </div>
  );
}

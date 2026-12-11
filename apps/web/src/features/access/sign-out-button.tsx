"use client";

import { Button, FormMessage } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useEndSession } from "./use-end-session.ts";

/** Ends this session and opens the sign-in page; the header shows it on every signed-in page. */
export function SignOutButton() {
  const t = useTranslations("Access");
  const { end, error, pending } = useEndSession();

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="outline" disabled={pending} onClick={() => end("sign-out")}>
        {t("account.signOut")}
      </Button>
      {error && <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>}
    </div>
  );
}

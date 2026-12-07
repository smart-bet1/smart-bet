"use client";

import { Button } from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { postAuth } from "./client.ts";
import type { AuthErrorKey } from "./errors.ts";
import { FormMessage } from "./form-parts.tsx";

/** Sign out here, or (unless `everywhere` is false) end every session on all devices. */
export function AccountActions({ everywhere = true }: { everywhere?: boolean }) {
  const t = useTranslations("Access");
  const router = useRouter();
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [pending, setPending] = useState(false);

  const run = async (path: "sign-out" | "revoke-sessions") => {
    setPending(true);
    const result = await postAuth(path);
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
      {everywhere && (
        <Button variant="destructive" disabled={pending} onClick={() => run("revoke-sessions")}>
          {t("account.signOutEverywhere")}
        </Button>
      )}
      {error && <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage>}
    </div>
  );
}

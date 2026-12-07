"use client";

import { FormMessage } from "@smart-bet/ui";
import { postAuth } from "@smart-bet/web-platform";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { authErrorKey } from "./errors.ts";

/**
 * Ends the session of a user the admin check refused, and says so once it has ended. It runs in
 * the browser: a page render cannot change cookies, and only the browser's own request carries
 * the admin origin that Better Auth trusts for a sign-out. Render it only after the server
 * confirmed the refusal, with a new key per render so a later refusal runs it again.
 */
export function EndSession() {
  const t = useTranslations("Access");
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    let mounted = true;
    void postAuth("sign-out", {}, authErrorKey).then((result) => {
      if (mounted && result.ok) setEnded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);
  return ended ? <FormMessage tone="info">{t("notices.sessionEnded")}</FormMessage> : null;
}

import { postAuth } from "@smart-bet/web-platform";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type AuthErrorKey, authErrorKey } from "./errors.ts";

/**
 * Ends this session ("sign-out") or every session of the account ("revoke-sessions"), then opens
 * the sign-in page. While the request runs `pending` is true; a refusal leaves its message key.
 */
export function useEndSession() {
  const router = useRouter();
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [pending, setPending] = useState(false);

  const end = async (path: "sign-out" | "revoke-sessions") => {
    setPending(true);
    const result = await postAuth(path, {}, authErrorKey);
    setPending(false);
    if (!result.ok) return setError(result.error);
    router.replace("/sign-in");
    router.refresh();
  };

  return { end, error, pending };
}

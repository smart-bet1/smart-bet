import { type AuthErrorKey, authErrorKey } from "./errors.ts";

// Browser calls to the auth API, through this app's own /api/auth proxy, so the session cookie
// belongs to the admin origin.

export type AuthResult = { ok: true } | { ok: false; error: AuthErrorKey };

export async function postAuth(path: string, body: unknown = {}): Promise<AuthResult> {
  try {
    const res = await fetch(`/api/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true };
    return { ok: false, error: authErrorKey(res.status, await res.json().catch(() => null)) };
  } catch {
    return { ok: false, error: "unexpected" };
  }
}

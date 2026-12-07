// Browser calls to the auth API, through the frontend's own /api/auth proxy (see proxy.ts), so
// the session cookie belongs to that frontend's origin.

export type AuthResult<E> = { ok: true } | { ok: false; error: E };

/**
 * Posts JSON to /api/auth/<path>. On failure `toError` turns the answer into the app's message
 * key; status 0 means no answer arrived (a network error).
 */
export async function postAuth<E>(
  path: string,
  body: unknown,
  toError: (status: number, body: unknown) => E,
): Promise<AuthResult<E>> {
  try {
    const res = await fetch(`/api/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true };
    return { ok: false, error: toError(res.status, await res.json().catch(() => null)) };
  } catch {
    return { ok: false, error: toError(0, null) };
  }
}

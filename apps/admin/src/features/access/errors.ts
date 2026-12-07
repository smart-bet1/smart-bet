// Maps an answer of the auth API to a message key under "Access.errors" in messages/ru.json.
// Admin has sign-in only, so it knows fewer answers than web.

export type AuthErrorKey = "invalidCredentials" | "tooManyRequests" | "unexpected";

export function authErrorKey(status: number, body: unknown): AuthErrorKey {
  if (status === 429) return "tooManyRequests";
  const code =
    typeof body === "object" && body !== null && "code" in body ? String(body.code) : undefined;
  return code === "INVALID_EMAIL_OR_PASSWORD" ? "invalidCredentials" : "unexpected";
}

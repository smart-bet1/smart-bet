// Maps an answer of the auth API to a message key under "Access.errors" in messages/ru.json.

export type AuthErrorKey =
  | "invalidCredentials"
  | "inviteInvalid"
  | "passwordTooShort"
  | "passwordTooLong"
  /** Checked in the browser: the two password fields differ. */
  | "passwordMismatch"
  | "resetLinkInvalid"
  | "alreadyRegistered"
  | "tooManyRequests"
  | "blocked"
  | "unexpected";

const BY_CODE: Readonly<Record<string, AuthErrorKey>> = {
  INVALID_EMAIL_OR_PASSWORD: "invalidCredentials",
  INVITE_INVALID: "inviteInvalid",
  PASSWORD_TOO_SHORT: "passwordTooShort",
  PASSWORD_TOO_LONG: "passwordTooLong",
  INVALID_TOKEN: "resetLinkInvalid",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "alreadyRegistered",
  USER_ALREADY_EXISTS: "alreadyRegistered",
  USER_BLOCKED: "blocked",
};

export function authErrorKey(status: number, body: unknown): AuthErrorKey {
  if (status === 429) return "tooManyRequests";
  const code =
    typeof body === "object" && body !== null && "code" in body ? String(body.code) : undefined;
  return (code !== undefined && Object.hasOwn(BY_CODE, code) && BY_CODE[code]) || "unexpected";
}

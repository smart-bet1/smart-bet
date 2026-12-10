import { AUTH_ERROR_CODES, type AuthErrorCode } from "@smart-bet/contracts";
import { authErrorKey as sharedAuthErrorKey } from "@smart-bet/web-platform";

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

const BY_CODE: Readonly<Record<AuthErrorCode, AuthErrorKey>> = {
  [AUTH_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD]: "invalidCredentials",
  [AUTH_ERROR_CODES.INVITE_INVALID]: "inviteInvalid",
  [AUTH_ERROR_CODES.PASSWORD_TOO_SHORT]: "passwordTooShort",
  [AUTH_ERROR_CODES.PASSWORD_TOO_LONG]: "passwordTooLong",
  [AUTH_ERROR_CODES.INVALID_TOKEN]: "resetLinkInvalid",
  [AUTH_ERROR_CODES.USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL]: "alreadyRegistered",
  [AUTH_ERROR_CODES.USER_ALREADY_EXISTS]: "alreadyRegistered",
  [AUTH_ERROR_CODES.USER_BLOCKED]: "blocked",
};

export function authErrorKey(status: number, body: unknown): AuthErrorKey {
  return sharedAuthErrorKey(BY_CODE, status, body);
}

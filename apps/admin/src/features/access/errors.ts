import { AUTH_ERROR_CODES, type SignInErrorCode } from "@smart-bet/contracts";
import { authErrorKey as sharedAuthErrorKey } from "@smart-bet/web-platform";

// Maps an answer of the auth API to a message key under "Access.errors" in messages/ru.json.
// Admin has sign-in only, so it knows fewer answers than web.

export type AuthErrorKey = "invalidCredentials" | "blocked" | "tooManyRequests" | "unexpected";

const BY_CODE: Readonly<Record<SignInErrorCode, AuthErrorKey>> = {
  [AUTH_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD]: "invalidCredentials",
  [AUTH_ERROR_CODES.USER_BLOCKED]: "blocked",
};

export function authErrorKey(status: number, body: unknown): AuthErrorKey {
  return sharedAuthErrorKey(BY_CODE, status, body);
}

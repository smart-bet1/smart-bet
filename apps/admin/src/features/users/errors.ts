// Maps an answer of the admin users API to a message key under "Users.errors" in
// messages/ru.json. Status 0 means no answer arrived (a network error or a timeout).

export const usersErrorKeys = [
  "invalid",
  "dayPassed",
  "signedOut",
  "forbidden",
  "inviteNotFound",
  "userNotFound",
  "inviteUsed",
  "inviteReplaced",
  "inviteRoleNotAllowed",
  "accountExists",
  "accessPermanent",
  "accessAlreadyEnded",
  "accessChangeConflict",
  "blockSelf",
  "blockAdmin",
  "userAlreadyBlocked",
  "userNotBlocked",
  "unavailable",
  "unexpected",
] as const;
export type UsersErrorKey = (typeof usersErrorKeys)[number];

const byCode: Readonly<Record<string, UsersErrorKey>> = {
  BAD_REQUEST: "invalid",
  ACCESS_UNTIL_INVALID: "dayPassed",
  INVITE_NOT_FOUND: "inviteNotFound",
  USER_NOT_FOUND: "userNotFound",
  INVITE_USED: "inviteUsed",
  INVITE_REPLACED: "inviteReplaced",
  INVITE_ROLE_NOT_ALLOWED: "inviteRoleNotAllowed",
  ACCOUNT_EXISTS: "accountExists",
  ACCESS_PERMANENT: "accessPermanent",
  ACCESS_ALREADY_ENDED: "accessAlreadyEnded",
  ACCESS_CHANGE_CONFLICT: "accessChangeConflict",
  BLOCK_SELF: "blockSelf",
  BLOCK_ADMIN: "blockAdmin",
  USER_ALREADY_BLOCKED: "userAlreadyBlocked",
  USER_NOT_BLOCKED: "userNotBlocked",
};

export function usersErrorKey(status: number, body: unknown): UsersErrorKey {
  if (status === 0 || status >= 500) return "unavailable";
  if (status === 401) return "signedOut";
  if (status === 403) return "forbidden";
  const code =
    typeof body === "object" && body !== null && "code" in body ? String(body.code) : undefined;
  const known = code === undefined ? undefined : byCode[code];
  if (known) return known;
  // A 404 without a known code: the accounts flag is off, so the API hides the routes.
  if (status === 404) return "unavailable";
  return "unexpected";
}

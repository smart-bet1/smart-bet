import { API_ERROR_CODES, type UsersErrorCode } from "@smart-bet/contracts";
import { errorKeyByCode } from "@smart-bet/web-platform";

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

const byCode: Readonly<Record<UsersErrorCode, UsersErrorKey>> = {
  [API_ERROR_CODES.BAD_REQUEST]: "invalid",
  [API_ERROR_CODES.ACCESS_UNTIL_INVALID]: "dayPassed",
  [API_ERROR_CODES.INVITE_NOT_FOUND]: "inviteNotFound",
  [API_ERROR_CODES.USER_NOT_FOUND]: "userNotFound",
  [API_ERROR_CODES.INVITE_USED]: "inviteUsed",
  [API_ERROR_CODES.INVITE_REPLACED]: "inviteReplaced",
  [API_ERROR_CODES.INVITE_ROLE_NOT_ALLOWED]: "inviteRoleNotAllowed",
  [API_ERROR_CODES.ACCOUNT_EXISTS]: "accountExists",
  [API_ERROR_CODES.ACCESS_PERMANENT]: "accessPermanent",
  [API_ERROR_CODES.ACCESS_ALREADY_ENDED]: "accessAlreadyEnded",
  [API_ERROR_CODES.ACCESS_CHANGE_CONFLICT]: "accessChangeConflict",
  [API_ERROR_CODES.BLOCK_SELF]: "blockSelf",
  [API_ERROR_CODES.BLOCK_ADMIN]: "blockAdmin",
  [API_ERROR_CODES.USER_ALREADY_BLOCKED]: "userAlreadyBlocked",
  [API_ERROR_CODES.USER_NOT_BLOCKED]: "userNotBlocked",
};

export const usersErrorKey: (status: number, body: unknown) => UsersErrorKey =
  errorKeyByCode(byCode);

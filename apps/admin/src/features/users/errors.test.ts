import { describe, expect, it } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import { usersErrorKey, usersErrorKeys } from "./errors.ts";

describe("usersErrorKey", () => {
  it.each([
    [400, { code: "BAD_REQUEST" }, "invalid"],
    [400, { code: "ACCESS_UNTIL_INVALID" }, "dayPassed"],
    [401, { code: "UNAUTHORIZED" }, "signedOut"],
    [403, { code: "FORBIDDEN" }, "forbidden"],
    [403, null, "forbidden"],
    [404, { code: "INVITE_NOT_FOUND" }, "inviteNotFound"],
    [404, { code: "USER_NOT_FOUND" }, "userNotFound"],
    [404, { code: "NOT_FOUND" }, "unavailable"],
    [409, { code: "INVITE_USED" }, "inviteUsed"],
    [409, { code: "INVITE_REPLACED" }, "inviteReplaced"],
    [409, { code: "INVITE_ROLE_NOT_ALLOWED" }, "inviteRoleNotAllowed"],
    [409, { code: "ACCOUNT_EXISTS" }, "accountExists"],
    [409, { code: "ACCESS_PERMANENT" }, "accessPermanent"],
    [409, { code: "ACCESS_ALREADY_ENDED" }, "accessAlreadyEnded"],
    [409, { code: "ACCESS_CHANGE_CONFLICT" }, "accessChangeConflict"],
    [409, { code: "BLOCK_SELF" }, "blockSelf"],
    [409, { code: "BLOCK_ADMIN" }, "blockAdmin"],
    [409, { code: "USER_ALREADY_BLOCKED" }, "userAlreadyBlocked"],
    [409, { code: "USER_NOT_BLOCKED" }, "userNotBlocked"],
    [409, { code: "SOMETHING_NEW" }, "unexpected"],
    [415, { code: "UNSUPPORTED_MEDIA_TYPE" }, "unexpected"],
    [500, { code: "INTERNAL" }, "unavailable"],
    [503, "not json", "unavailable"],
    [0, null, "unavailable"],
  ] as const)("%i %j → %s", (status, body, key) => {
    expect(usersErrorKey(status, body)).toBe(key);
  });

  it("has a Russian message for every key", () => {
    for (const key of usersErrorKeys) expect(messages.Users.errors[key]).toMatch(/[а-яё]/i);
    expect(Object.keys(messages.Users.errors).sort()).toEqual([...usersErrorKeys].sort());
  });
});

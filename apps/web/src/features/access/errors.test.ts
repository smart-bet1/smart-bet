import { describe, expect, it } from "vitest";
import { authErrorKey } from "./errors.ts";

describe("authErrorKey", () => {
  it.each([
    [401, { code: "INVALID_EMAIL_OR_PASSWORD" }, "invalidCredentials"],
    [403, { code: "INVITE_INVALID" }, "inviteInvalid"],
    [400, { code: "PASSWORD_TOO_SHORT" }, "passwordTooShort"],
    [400, { code: "INVALID_TOKEN" }, "resetLinkInvalid"],
    [429, { message: "Too many requests" }, "tooManyRequests"],
    [500, { code: "SOMETHING_NEW" }, "unexpected"],
    [502, "not json", "unexpected"],
  ])("%i %j → %s", (status, body, key) => {
    expect(authErrorKey(status, body)).toBe(key);
  });
});

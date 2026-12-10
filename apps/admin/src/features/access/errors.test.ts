import { describe, expect, it } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import { authErrorKey } from "./errors.ts";

describe("authErrorKey", () => {
  it.each([
    [401, { code: "INVALID_EMAIL_OR_PASSWORD" }, "invalidCredentials"],
    [403, { code: "USER_BLOCKED", message: "Account blocked" }, "blocked"],
    [429, { message: "Too many requests" }, "tooManyRequests"],
    [403, { code: "INVALID_ORIGIN" }, "unexpected"],
    [403, { code: "INVITE_INVALID" }, "unexpected"],
    [400, { code: "constructor" }, "unexpected"],
    [502, "not json", "unexpected"],
  ] as const)("%i %j → %s", (status, body, key) => {
    expect(authErrorKey(status, body)).toBe(key);
    expect(messages.Access.errors[key]).toBeTruthy();
  });
});

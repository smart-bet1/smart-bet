import { describe, expect, it } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import { passwordMismatch } from "./passwords.ts";

describe("passwordMismatch", () => {
  it("passes equal passwords", () => {
    expect(passwordMismatch("correct horse", "correct horse")).toBeNull();
  });

  it("reports different passwords with a localized message", () => {
    const key = passwordMismatch("correct horse", "correct hose");
    expect(key).toBe("passwordMismatch");
    expect(messages.Access.errors.passwordMismatch).toBe("Пароли не совпадают.");
  });
});

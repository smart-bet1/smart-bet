import type { AuthErrorKey } from "./errors.ts";

/** The browser-side check before a new password is sent: both fields must match. */
export const passwordMismatch = (password = "", confirmation = ""): AuthErrorKey | null =>
  password === confirmation ? null : "passwordMismatch";

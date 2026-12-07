// Why the admin check sent a visitor to sign-in: a key under "Access.notices" in messages/ru.json.
export const signInNotices = ["refused", "unavailable"] as const;
export type SignInNotice = (typeof signInNotices)[number];

export const isSignInNotice = (value: unknown): value is SignInNotice =>
  typeof value === "string" && (signInNotices as readonly string[]).includes(value);

export const signInPath = (notice?: SignInNotice) =>
  notice ? `/sign-in?notice=${notice}` : "/sign-in";

import { createHash, randomBytes } from "node:crypto";

/** 256 random bits, URL-safe: the secret part of an invite link. */
export const generateToken = (): string => randomBytes(32).toString("base64url");

/** Only this hash is stored, so reading the database does not yield a usable link. */
export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Random } from "./ports.ts";

export const systemRandom: Random = {
  /** 256 random bits, URL-safe: the secret part of an invite link. */
  token: () => randomBytes(32).toString("base64url"),
  id: () => randomUUID(),
};

/** Only this hash is stored, so reading the database does not yield a usable link. */
export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

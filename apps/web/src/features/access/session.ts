import { cookies } from "next/headers";
import { z } from "zod";
import { webConfig } from "../../config.ts";

// Server-side: who is signed in, asked of the API with the browser's cookies.

const sessionSchema = z.object({ user: z.object({ email: z.string() }) }).nullable();

export type WebSession = z.infer<typeof sessionSchema>;

export async function getSession(): Promise<WebSession> {
  const cookie = (await cookies()).toString();
  if (!cookie) return null;
  const res = await fetch(new URL("/api/auth/get-session", webConfig().apiUrl), {
    headers: { cookie },
    cache: "no-store",
  });
  if (!res.ok) return null;
  return sessionSchema.parse(await res.json());
}

import { z } from "zod";
import type { ClientIpSource } from "../../config.ts";

// Rate limits on the API count per client IP, and the API takes it from the x-forwarded-for this
// app sends. That value must come from a trusted source, never from the client's own header:
// otherwise a client gets a fresh bucket per request, or every client shares one.

const ipAddress = z.union([z.ipv4(), z.ipv6()]);

/** Development without a proxy: every request is the one local client. */
const LOCAL = "127.0.0.1";

export function resolveClientIp(headers: Headers, source: ClientIpSource): string | null {
  let candidate: string | undefined;
  if (source.kind === "local") return LOCAL;
  if (source.kind === "header") candidate = headers.get(source.name)?.trim();
  else {
    // Each trusted proxy appends the address it saw; entries further left are the client's own.
    const entries = (headers.get("x-forwarded-for") ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    candidate = entries[entries.length - source.hops];
  }
  return candidate && ipAddress.safeParse(candidate).success ? candidate : null;
}

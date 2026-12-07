import { z } from "zod";

// Rate limits on the API count per client IP: the address a frontend sends in
// FORWARDED_CLIENT_IP_HEADER. It must come from a trusted source, never from the client's own
// headers: otherwise a client gets a fresh bucket per request, or every client shares one.

/**
 * Where the client's IP comes from (rate limits count per IP). Only a trusted edge proxy may set
 * it: either a header it writes (e.g. x-real-ip) or the address it appends to x-forwarded-for,
 * `hops` entries from the right. Outside production with neither set, every request counts as
 * one local client.
 */
export type ClientIpSource =
  | { kind: "header"; name: string }
  | { kind: "forwardedFor"; hops: number }
  | { kind: "local" };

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

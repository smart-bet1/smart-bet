/** One entry of Next's `headers()` config: the headers sent on every path that matches `source`. */
export type HeaderRule = { source: string; headers: { key: string; value: string }[] };

/**
 * Headers web and admin send on every response. Neither app may be framed: admin's one-click
 * writes and web's account pages would be open to clickjacking. HSTS is set at the TLS edge, which
 * knows whether the request came over HTTPS; a full CSP needs nonces and is not set here.
 */
const EVERY_RESPONSE = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

/**
 * The `headers()` rules for an app. `noReferrerPaths` are pages whose URL carries a secret (an
 * invite or reset token): they send no Referer at all. Next applies the last matching rule for a
 * key, so they come after the general rule.
 */
export function securityHeaders(noReferrerPaths: readonly string[] = []): HeaderRule[] {
  return [
    { source: "/:path*", headers: EVERY_RESPONSE },
    ...noReferrerPaths.map((source) => ({
      source,
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    })),
  ];
}

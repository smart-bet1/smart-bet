import { describe, expect, it } from "vitest";
import { securityHeaders } from "./security-headers.ts";

const headerValue = (rules: ReturnType<typeof securityHeaders>, source: string, key: string) =>
  rules.find((rule) => rule.source === source)?.headers.find((header) => header.key === key)?.value;

describe("securityHeaders", () => {
  it("forbids framing and sniffing and trims the Referer on every path", () => {
    const rules = securityHeaders();
    expect(rules).toHaveLength(1);
    expect(headerValue(rules, "/:path*", "Content-Security-Policy")).toBe("frame-ancestors 'none'");
    expect(headerValue(rules, "/:path*", "X-Frame-Options")).toBe("DENY");
    expect(headerValue(rules, "/:path*", "X-Content-Type-Options")).toBe("nosniff");
    expect(headerValue(rules, "/:path*", "Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
  });

  it("sends no Referer from token pages, after the general rule so Next applies it last", () => {
    const rules = securityHeaders(["/invite", "/reset-password"]);
    expect(rules.map((rule) => rule.source)).toEqual(["/:path*", "/invite", "/reset-password"]);
    expect(headerValue(rules, "/invite", "Referrer-Policy")).toBe("no-referrer");
    expect(headerValue(rules, "/reset-password", "Referrer-Policy")).toBe("no-referrer");
  });
});

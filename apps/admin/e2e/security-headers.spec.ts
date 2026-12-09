import { expect, test } from "@playwright/test";

// The headers come from next.config.ts on every response, the admin check's redirect included.

// A plain request, not a page: one engine is enough.
test.skip(({ browserName }) => browserName !== "chromium");

for (const path of ["/", "/sign-in", "/users"]) {
  test(`${path} sends the security headers`, async ({ request }) => {
    const headers = (await request.get(path, { maxRedirects: 0 })).headers();
    expect(headers).toMatchObject({
      "content-security-policy": "frame-ancestors 'none'",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    });
  });
}

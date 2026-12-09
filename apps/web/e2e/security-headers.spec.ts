import { expect, test } from "@playwright/test";

// The headers come from next.config.ts on every response, whatever the page renders (a page
// behind the accounts flag answers 404 here, and still carries them).

// A plain request, not a page: one engine is enough.
test.skip(({ browserName }) => browserName !== "chromium");

const EVERY_RESPONSE = {
  "content-security-policy": "frame-ancestors 'none'",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
};

for (const [path, referrerPolicy] of [
  ["/", "strict-origin-when-cross-origin"],
  ["/sign-in", "strict-origin-when-cross-origin"],
  ["/invite?token=t", "no-referrer"],
  ["/reset-password?token=t", "no-referrer"],
] as const) {
  test(`${path} sends the security headers`, async ({ request }) => {
    const headers = (await request.get(path, { maxRedirects: 0 })).headers();
    expect(headers).toMatchObject({ ...EVERY_RESPONSE, "referrer-policy": referrerPolicy });
  });
}

import { beforeEach, describe, expect, it, vi } from "vitest";

const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "tz" && cookie.value !== undefined ? { name, value: cookie.value } : undefined,
  }),
}));

const { requestTimeZone } = await import("./request-time-zone.ts");

beforeEach(() => {
  cookie.value = undefined;
});

describe("the request's time zone", () => {
  it("is UTC before the browser has set its cookie", async () => {
    expect(await requestTimeZone()).toBe("UTC");
  });

  it.each(["Mars/Olympus", "Europe/Moscow; path=/", ""])(
    "is UTC for a cookie of %j",
    async (value) => {
      cookie.value = value;
      expect(await requestTimeZone()).toBe("UTC");
    },
  );

  it("is the cookie's zone, by its canonical name", async () => {
    cookie.value = "europe/moscow";
    expect(await requestTimeZone()).toBe("Europe/Moscow");
  });
});

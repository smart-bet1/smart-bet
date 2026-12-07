import { describe, expect, it } from "vitest";
import {
  FEEDBACK_TEXT_MAX_LENGTH,
  type FeedbackDraft,
  feedbackDraftSchema,
  isSecretParam,
  sanitizeFeedbackUrl,
} from "./feedback.ts";

const draft = (
  overrides: Partial<FeedbackDraft["context"]> = {},
  text = "Не грузится",
): unknown => ({
  text,
  category: "bug",
  context: {
    url: "/matches?sport=football",
    filters: { sport: "football" },
    theme: "dark",
    clientTime: "2026-12-07T12:00:00.000Z",
    ...overrides,
  },
});

describe("sanitizeFeedbackUrl", () => {
  it.each([
    ["/invite?token=abc", "/invite"],
    ["/reset-password?token=abc&lang=ru", "/reset-password?lang=ru"],
    ["/matches?sport=football&league=1&league=2", "/matches?sport=football&league=1&league=2"],
    ["/x?inviteToken=a&access_token=b&Password=c&email=d&code=e&page=2", "/x?page=2"],
    ["/matches#access_token=abc", "/matches"],
    ["/matches?", "/matches"],
    ["/matches?&sport=1&&", "/matches?sport=1"],
    ["/x?to%6Ben=a&q=%E2%9C%93", "/x?q=%E2%9C%93"],
    ["/x?%E0%A4%A=a&q=1", "/x?q=1"],
    ["/x?reset+token=a&q=1", "/x?q=1"],
  ])("%s → %s", (input, expected) => {
    expect(sanitizeFeedbackUrl(input)).toBe(expected);
  });
});

describe("isSecretParam", () => {
  it.each([
    ["token", true],
    ["reset_token", true],
    ["X-Api-Key", true],
    ["apiKey", true],
    ["userEmail", true],
    ["sport", false],
    ["countryCode", false],
    ["sortKey", false],
  ])("%s → %s", (name, expected) => {
    expect(isSecretParam(name)).toBe(expected);
  });
});

describe("feedbackDraftSchema", () => {
  it("keeps the context and trims the text", () => {
    const parsed = feedbackDraftSchema.parse(draft({}, "  Не грузится  "));
    expect(parsed).toEqual({
      text: "Не грузится",
      category: "bug",
      context: {
        url: "/matches?sport=football",
        filters: { sport: "football" },
        theme: "dark",
        clientTime: "2026-12-07T12:00:00.000Z",
      },
    });
  });

  it("drops secrets from the URL and the filter state", () => {
    const parsed = feedbackDraftSchema.parse(
      draft({ url: "/reset-password?token=abc", filters: { token: "abc", sport: ["a", "b"] } }),
    );
    expect(parsed.context.url).toBe("/reset-password");
    expect(parsed.context.filters).toEqual({ sport: ["a", "b"] });
  });

  it.each([
    ["another host", draft({ url: "//evil.example/x" })],
    ["another host, backslash", draft({ url: "/\\evil.example/x" })],
    ["another host, tab", draft({ url: "/\t/evil.example/x" })],
    ["an absolute URL", draft({ url: "https://evil.example/x" })],
    ["an unknown theme", draft({ theme: "blue" as "dark" })],
    ["a time without offset", draft({ clientTime: "2026-12-07T12:00:00" })],
    ["empty text", draft({}, "   ")],
    ["too long text", draft({}, "a".repeat(FEEDBACK_TEXT_MAX_LENGTH + 1))],
    ["too much filter state", draft({ filters: { big: "a".repeat(9000) } })],
  ])("refuses %s", (_name, input) => {
    expect(feedbackDraftSchema.safeParse(input).success).toBe(false);
  });

  it("accepts no category", () => {
    const input = { ...(draft() as object), category: null };
    expect(feedbackDraftSchema.parse(input).category).toBeNull();
  });
});

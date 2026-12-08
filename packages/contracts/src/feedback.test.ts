import { describe, expect, it } from "vitest";
import {
  FEEDBACK_FILTERS_MAX_LENGTH,
  FEEDBACK_TEXT_MAX_LENGTH,
  FEEDBACK_URL_MAX_LENGTH,
  type FeedbackDraft,
  feedbackCursor,
  feedbackCursorSchema,
  feedbackDraftSchema,
  feedbackQuerySchema,
  feedbackStatusRequestSchema,
  isFeedbackPagePath,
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
    ["Authorization", true],
    ["sid", true],
    ["session_id", true],
    ["otp", true],
    ["jwt", true],
    ["aws-access-key", true],
    ["privateKey", true],
    ["credentials", true],
    ["invite", true],
    ["inviteToken", true],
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
        truncated: false,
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

  it("drops secret names at every depth of the filter state", () => {
    const filters = {
      odds: { min: "1.50", apiKey: "k" },
      rows: [{ league: "epl", session: "s" }],
      nested: { deeper: { password: "p", keep: 1 } },
    };
    expect(feedbackDraftSchema.parse(draft({ filters })).context.filters).toEqual({
      odds: { min: "1.50" },
      rows: [{ league: "epl" }],
      nested: { deeper: { keep: 1 } },
    });
  });

  it("cuts an overlong URL to the limit and records it", () => {
    const url = `/matches?q=${"a".repeat(FEEDBACK_URL_MAX_LENGTH)}`;
    const { context } = feedbackDraftSchema.parse(draft({ url }));
    expect(context.url).toBe(url.slice(0, FEEDBACK_URL_MAX_LENGTH));
    expect(context.truncated).toBe(true);
  });

  it("keeps the filters that fit, leaves out the rest and records it", () => {
    const big = "a".repeat(FEEDBACK_FILTERS_MAX_LENGTH);
    const filters = { sport: "football", big, ["x".repeat(101)]: "long name", league: "epl" };
    const { context } = feedbackDraftSchema.parse(draft({ filters }));
    expect(context.filters).toEqual({ sport: "football", league: "epl" });
    expect(context.truncated).toBe(true);
  });

  it("refuses filter state nested deeper than 8 levels, without overflowing the stack", () => {
    const nest = (depth: number): unknown => (depth === 0 ? "x" : { a: nest(depth - 1) });
    expect(feedbackDraftSchema.safeParse(draft({ filters: nest(8) as never })).success).toBe(true);
    expect(feedbackDraftSchema.safeParse(draft({ filters: nest(9) as never })).success).toBe(false);
    let deep: unknown = "x";
    for (let i = 0; i < 100_000; i += 1) deep = [deep];
    expect(feedbackDraftSchema.safeParse(draft({ filters: { deep } as never })).success).toBe(
      false,
    );
  });

  it("measures the kept filters exactly at the limit", () => {
    // {"a":"…"} is 8 characters around the value.
    const exact = { a: "x".repeat(FEEDBACK_FILTERS_MAX_LENGTH - 8) };
    expect(feedbackDraftSchema.parse(draft({ filters: exact })).context).toMatchObject({
      filters: exact,
      truncated: false,
    });
    const over = { a: "x".repeat(FEEDBACK_FILTERS_MAX_LENGTH - 7) };
    expect(feedbackDraftSchema.parse(draft({ filters: over })).context).toMatchObject({
      filters: {},
      truncated: true,
    });
  });

  it("keeps a truncation recorded by an earlier step", () => {
    expect(feedbackDraftSchema.parse(draft({ truncated: true })).context.truncated).toBe(true);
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
  ])("refuses %s", (_name, input) => {
    expect(feedbackDraftSchema.safeParse(input).success).toBe(false);
  });

  it("accepts no category", () => {
    const input = { ...(draft() as object), category: null };
    expect(feedbackDraftSchema.parse(input).category).toBeNull();
  });
});

describe("isFeedbackPagePath", () => {
  it.each([
    ["/matches?sport=football", true],
    ["/", true],
    ["//evil.example/x", false],
    ["/\\evil.example", false],
    ["/\t/evil.example", false],
    ["https://evil.example/", false],
    ["javascript:alert(1)", false],
    ["matches", false],
  ])("%j → %s", (value, expected) => {
    expect(isFeedbackPagePath(value)).toBe(expected);
  });
});

describe("feedback inbox contracts", () => {
  const id = "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

  it("reads back the cursor feedbackCursor wrote", () => {
    const cursor = feedbackCursor({ createdAt: "2026-12-01T10:00:00.000Z", id });
    expect(feedbackCursorSchema.parse(cursor)).toEqual({
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
      id,
    });
    expect(feedbackCursorSchema.safeParse("nonsense").success).toBe(false);
  });

  it("filters by status and by category, `none` included", () => {
    expect(feedbackQuerySchema.parse({ status: "in_progress", category: "none" })).toEqual({
      status: "in_progress",
      category: "none",
    });
    expect(feedbackQuerySchema.safeParse({ status: "closed" }).success).toBe(false);
    expect(feedbackQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
  });

  it("takes the status the admin saw and the one to change to, both known", () => {
    const body = { from: "new", status: "done" };
    expect(feedbackStatusRequestSchema.parse(body)).toEqual(body);
    expect(feedbackStatusRequestSchema.safeParse({ status: "done" }).success).toBe(false);
    expect(feedbackStatusRequestSchema.safeParse({ ...body, status: "closed" }).success).toBe(
      false,
    );
    expect(feedbackStatusRequestSchema.safeParse({ ...body, x: 1 }).success).toBe(false);
  });
});

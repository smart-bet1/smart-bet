import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.hoisted(() => vi.fn());
const listFeedback = vi.hoisted(() => vi.fn());
const requireFlag = vi.hoisted(() => vi.fn());
const FeedbackScreen = vi.hoisted(() =>
  vi.fn(({ reports }: { reports: { id: string }[] | null }) =>
    reports === null ? "no-grid" : reports.map((report) => report.id).join(","),
  ),
);
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@smart-bet/web-platform/server", () => ({ apiRequest: async () => ({}) }));
vi.mock("../../config.ts", () => ({
  adminConfig: () => ({ apiUrl: "http://api.test", clientIp: { kind: "local" } }),
}));
vi.mock("../../features/access/admin-gate.ts", () => ({ requireAdmin }));
vi.mock("../../features/feedback/api.ts", () => ({ listFeedback }));
vi.mock("../../flags.ts", () => ({ requireFlag }));
vi.mock("../../features/feedback/feedback-screen.tsx", () => ({ FeedbackScreen }));

const { default: FeedbackPage } = await import("./page.tsx");

const render = async (query: Record<string, string | string[]>) => {
  const props = { searchParams: Promise.resolve(query) } as Parameters<typeof FeedbackPage>[0];
  return renderToStaticMarkup(await FeedbackPage(props));
};

const CURSOR = "2026-12-01T10:00:00.000Z_0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const page = (nextCursor: string | null) => ({
  ok: true,
  page: { reports: [{ id: "f1" }], nextCursor },
});

beforeEach(() => {
  requireAdmin.mockReset().mockResolvedValue({ id: "a1", role: "admin" });
  listFeedback.mockReset();
  requireFlag.mockReset().mockResolvedValue(undefined);
  FeedbackScreen.mockClear();
});

describe("the feedback inbox page", () => {
  it("loads nothing when the admin check redirects", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(render({})).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(listFeedback).not.toHaveBeenCalled();
    expect(requireFlag).not.toHaveBeenCalled();
  });

  it("checks the accounts flag after the admin check, and loads nothing while it is off", async () => {
    requireFlag.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(render({})).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(requireFlag).toHaveBeenCalledWith("accounts");
    expect(requireAdmin.mock.invocationCallOrder[0]).toBeLessThan(
      requireFlag.mock.invocationCallOrder[0] ?? 0,
    );
    expect(listFeedback).not.toHaveBeenCalled();
  });

  it("loads the filtered page and links to the next one, keeping the filters", async () => {
    listFeedback.mockResolvedValue(page(CURSOR));
    const html = await render({ status: "done", category: ["bug", "idea"] });
    expect(listFeedback).toHaveBeenCalledWith({ status: "done" }, expect.anything());
    expect(FeedbackScreen.mock.calls[0]?.[0]).toMatchObject({
      reports: [{ id: "f1" }],
      search: { status: "done" },
    });
    expect(html).toContain("f1");
    expect(html).toContain(`href="/feedback?status=done&amp;cursor=${encodeURIComponent(CURSOR)}"`);
    expect(html).not.toContain("pages.first");
  });

  it("links back to the first page of the same filters", async () => {
    listFeedback.mockResolvedValue(page(null));
    const html = await render({ category: "none", cursor: CURSOR });
    expect(html).toContain('href="/feedback?category=none"');
    expect(html).toContain("pages.first");
    expect(html).not.toContain("pages.next");
  });

  it.each(["invalid", "unavailable", "forbidden"])(
    "says why the list failed (%s)",
    async (error) => {
      listFeedback.mockResolvedValue({ ok: false, error });
      const html = await render({ status: "closed" });
      expect(html).toContain(`errors.${error}`);
      expect(html).toContain('role="alert"');
      expect(html).toContain("no-grid");
    },
  );
});

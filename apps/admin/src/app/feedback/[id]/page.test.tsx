import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.hoisted(() => vi.fn());
const getFeedbackReport = vi.hoisted(() => vi.fn());
const requireFlag = vi.hoisted(() => vi.fn());
const FeedbackReportView = vi.hoisted(() =>
  vi.fn(({ report }: { report: { id: string } }) => `report:${report.id}`),
);
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string, values?: Record<string, string>) =>
    values ? `${key} ${JSON.stringify(values)}` : key,
}));
vi.mock("@smart-bet/web-platform/server", () => ({ apiRequest: async () => ({}) }));
vi.mock("../../../config.ts", () => ({
  adminConfig: () => ({ apiUrl: "http://api.test", clientIp: { kind: "local" } }),
}));
vi.mock("../../../features/access/admin-gate.ts", () => ({ requireAdmin }));
vi.mock("../../../features/feedback/api.ts", () => ({ getFeedbackReport }));
vi.mock("../../../flags.ts", () => ({ requireFlag }));
vi.mock("../../../features/feedback/feedback-report.tsx", () => ({ FeedbackReportView }));

const { default: FeedbackReportPage } = await import("./page.tsx");

const ID = "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const render = async (id = ID) => {
  const props = { params: Promise.resolve({ id }) } as Parameters<typeof FeedbackReportPage>[0];
  return renderToStaticMarkup(await FeedbackReportPage(props));
};

beforeEach(() => {
  requireAdmin.mockReset().mockResolvedValue({ id: "a1", role: "admin" });
  getFeedbackReport.mockReset();
  requireFlag.mockReset().mockResolvedValue(undefined);
});

describe("the feedback report page", () => {
  it("loads nothing when the admin check redirects", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(render()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(getFeedbackReport).not.toHaveBeenCalled();
    expect(requireFlag).not.toHaveBeenCalled();
  });

  it("loads nothing while the accounts flag is off", async () => {
    requireFlag.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(render()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(requireFlag).toHaveBeenCalledWith("accounts");
    expect(getFeedbackReport).not.toHaveBeenCalled();
  });

  it("shows the report, titled with its UTC time, and links back to the inbox", async () => {
    getFeedbackReport.mockResolvedValue({
      ok: true,
      report: { id: ID, createdAt: "2026-12-07T12:00:01.000Z" },
    });
    const html = await render();
    expect(getFeedbackReport).toHaveBeenCalledWith(ID, expect.anything());
    expect(html).toContain(`report:${ID}`);
    expect(html).toContain("07.12.2026, 12:00 UTC");
    expect(html).toContain('href="/feedback"');
    expect(html).toContain('<nav aria-label="report.back"');
  });

  it.each(["notFound", "forbidden", "unavailable"])(
    "says why the report failed (%s)",
    async (error) => {
      getFeedbackReport.mockResolvedValue({ ok: false, error });
      const html = await render();
      expect(html).toContain(`errors.${error}`);
      expect(html).toContain('role="alert"');
      expect(FeedbackReportView).not.toHaveBeenCalled();
    },
  );
});

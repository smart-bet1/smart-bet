import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.hoisted(() => vi.fn());
const requireFlag = vi.hoisted(() => vi.fn());
const getDataHealth = vi.hoisted(() => vi.fn());
const DataHealthScreen = vi.hoisted(() => vi.fn(() => "the-report"));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@smart-bet/web-platform/server", () => ({ apiRequest: async () => ({}) }));
vi.mock("../../config.ts", () => ({
  adminConfig: () => ({ apiUrl: "http://api.test", clientIp: { kind: "local" } }),
}));
vi.mock("../../features/access/admin-gate.ts", () => ({ requireAdmin }));
vi.mock("../../features/data-health/api.ts", () => ({ getDataHealth }));
vi.mock("../../features/data-health/data-health-screen.tsx", () => ({ DataHealthScreen }));
vi.mock("../../flags.ts", () => ({ requireFlag }));

const { default: DataHealthPage } = await import("./page.tsx");

beforeEach(() => {
  requireAdmin.mockReset().mockResolvedValue({ id: "a1", role: "admin" });
  requireFlag.mockReset().mockResolvedValue(undefined);
  getDataHealth.mockReset();
  DataHealthScreen.mockClear();
});

describe("the data health page", () => {
  it("loads nothing when the admin check redirects", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(DataHealthPage()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(requireFlag).not.toHaveBeenCalled();
    expect(getDataHealth).not.toHaveBeenCalled();
  });

  it("checks the accounts flag after the admin check, and loads nothing while it is off", async () => {
    requireFlag.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(DataHealthPage()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(requireFlag).toHaveBeenCalledWith("accounts");
    expect(getDataHealth).not.toHaveBeenCalled();
  });

  it("shows the report", async () => {
    getDataHealth.mockResolvedValue({ ok: true, report: { jobs: [] } });
    const html = renderToStaticMarkup(await DataHealthPage());
    expect(html).toContain("the-report");
    expect(html).toContain("title");
  });

  it("shows why the report could not be read", async () => {
    getDataHealth.mockResolvedValue({ ok: false, error: "forbidden" });
    const html = renderToStaticMarkup(await DataHealthPage());
    expect(html).toContain('role="alert"');
    expect(html).toContain("errors.forbidden");
    expect(DataHealthScreen).not.toHaveBeenCalled();
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.hoisted(() => vi.fn());
const listAudit = vi.hoisted(() => vi.fn());
const requireFlag = vi.hoisted(() => vi.fn());
const AuditScreen = vi.hoisted(() =>
  vi.fn(({ records }: { records: { id: string }[] | null }) =>
    records === null ? "no-grid" : records.map((record) => record.id).join(","),
  ),
);
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@smart-bet/web-platform/server", () => ({ apiRequest: async () => ({}) }));
vi.mock("../../config.ts", () => ({
  adminConfig: () => ({ apiUrl: "http://api.test", clientIp: { kind: "local" } }),
}));
vi.mock("../../features/access/admin-gate.ts", () => ({ requireAdmin }));
vi.mock("../../features/audit/api.ts", () => ({ listAudit }));
vi.mock("../../flags.ts", () => ({ requireFlag }));
vi.mock("../../features/audit/audit-screen.tsx", () => ({ AuditScreen }));

const { default: AuditPage } = await import("./page.tsx");

const render = async (query: Record<string, string | string[]>) => {
  // Only searchParams is read; params is unused on this route.
  const props = { searchParams: Promise.resolve(query) } as Parameters<typeof AuditPage>[0];
  return renderToStaticMarkup(await AuditPage(props));
};

const CURSOR = "2026-12-01T10:00:00.000Z_0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const page = (nextCursor: string | null) => ({
  ok: true,
  page: { records: [{ id: "r1" }], nextCursor },
});

beforeEach(() => {
  requireAdmin.mockReset().mockResolvedValue({ id: "a1", role: "admin" });
  listAudit.mockReset();
  requireFlag.mockReset().mockResolvedValue(undefined);
  AuditScreen.mockClear();
});

describe("the audit page", () => {
  it("loads nothing when the admin check redirects", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(render({})).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(listAudit).not.toHaveBeenCalled();
    expect(requireFlag).not.toHaveBeenCalled();
  });

  it("checks the accounts flag after the admin check, and loads nothing while it is off", async () => {
    requireFlag.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(render({})).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(requireFlag).toHaveBeenCalledWith("accounts");
    expect(requireAdmin.mock.invocationCallOrder[0]).toBeLessThan(
      requireFlag.mock.invocationCallOrder[0] ?? 0,
    );
    expect(listAudit).not.toHaveBeenCalled();
  });

  it("loads the filtered page and links to the next one, keeping the filters", async () => {
    listAudit.mockResolvedValue(page(CURSOR));
    const html = await render({ action: "user.blocked", actor: ["a", "b"] });
    expect(listAudit).toHaveBeenCalledWith({ action: "user.blocked" }, expect.anything());
    expect(AuditScreen.mock.calls[0]?.[0]).toMatchObject({
      records: [{ id: "r1" }],
      search: { action: "user.blocked" },
    });
    expect(html).toContain("r1");
    expect(html).toContain('<nav aria-label="back"');
    expect(html).toContain('<nav aria-label="pages.label"');
    expect(html).toContain(
      `href="/audit?action=user.blocked&amp;cursor=${encodeURIComponent(CURSOR)}"`,
    );
    expect(html).not.toContain("pages.first");
  });

  it("links back to the first page of the same filters", async () => {
    listAudit.mockResolvedValue(page(null));
    const html = await render({ target: "ann@example.com", cursor: CURSOR });
    expect(listAudit).toHaveBeenCalledWith(
      { target: "ann@example.com", cursor: CURSOR },
      expect.anything(),
    );
    expect(html).toContain('href="/audit?target=ann%40example.com"');
    expect(html).toContain("pages.first");
    expect(html).not.toContain("pages.next");
  });

  it.each([
    ["invalid", "errors.invalid"],
    ["unavailable", "errors.unavailable"],
    ["forbidden", "errors.forbidden"],
  ])("says why the log failed (%s), keeping the filters", async (error, key) => {
    listAudit.mockResolvedValue({ ok: false, error });
    const html = await render({ from: "2026-12-02", to: "2026-12-01" });
    expect(html).toContain(key);
    expect(html).toContain('role="alert"');
    expect(html).toContain("no-grid");
  });
});

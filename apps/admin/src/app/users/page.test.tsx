import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.hoisted(() => vi.fn());
const listUsers = vi.hoisted(() => vi.fn());
const requireFlag = vi.hoisted(() => vi.fn());
const UsersScreen = vi.hoisted(() =>
  vi.fn(({ rows }: { rows: { email: string }[] }) => rows.map((row) => row.email).join(",")),
);
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@smart-bet/web-platform/server", () => ({ apiRequest: async () => ({}) }));
vi.mock("../../config.ts", () => ({
  adminConfig: () => ({ apiUrl: "http://api.test", clientIp: { kind: "local" } }),
}));
vi.mock("../../features/access/admin-gate.ts", () => ({ requireAdmin }));
vi.mock("../../features/users/api.ts", () => ({ listUsers }));
vi.mock("../../flags.ts", () => ({ requireFlag }));
vi.mock("../../features/users/users-screen.tsx", () => ({ UsersScreen }));

const { default: UsersPage } = await import("./page.tsx");

const render = async (query: Record<string, string | string[]>) => {
  // Only searchParams is read; params is unused on this route.
  const props = { searchParams: Promise.resolve(query) } as Parameters<typeof UsersPage>[0];
  return renderToStaticMarkup(await UsersPage(props));
};

const page = (nextCursor: string | null) => ({
  ok: true,
  page: { users: [{ email: "ann@example.com" }], nextCursor },
});

beforeEach(() => {
  requireAdmin.mockReset().mockResolvedValue({ id: "a1", role: "admin" });
  listUsers.mockReset();
  requireFlag.mockReset().mockResolvedValue(undefined);
  UsersScreen.mockClear();
});

describe("the users page", () => {
  it("loads nothing when the admin check redirects", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(render({})).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(listUsers).not.toHaveBeenCalled();
    expect(requireFlag).not.toHaveBeenCalled();
  });

  it("checks the accounts flag after the admin check, and loads nothing while it is off", async () => {
    requireFlag.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
    await expect(render({})).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(requireFlag).toHaveBeenCalledWith("accounts");
    expect(requireAdmin.mock.invocationCallOrder[0]).toBeLessThan(
      requireFlag.mock.invocationCallOrder[0] ?? 0,
    );
    expect(listUsers).not.toHaveBeenCalled();
  });

  it("gives the screen today's UTC day, the earliest last day it offers", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-08T23:59:59Z") });
    try {
      listUsers.mockResolvedValue(page(null));
      await render({});
      expect(UsersScreen.mock.calls[0]?.[0]).toMatchObject({ today: "2026-12-08" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the first page, with a link to the next one", async () => {
    listUsers.mockResolvedValue(page("2026-12-01T10:00:00.000Z_u1"));
    const html = await render({});
    expect(listUsers).toHaveBeenCalledWith(undefined, expect.anything());
    expect(html).toContain("ann@example.com");
    expect(html).toContain('href="/users?cursor=2026-12-01T10%3A00%3A00.000Z_u1"');
    expect(html).toContain("pages.next");
    expect(html).not.toContain("pages.first");
  });

  it("reads the page after the cursor, with a link back to the first page", async () => {
    listUsers.mockResolvedValue(page(null));
    const html = await render({ cursor: "2026-12-01T10:00:00.000Z_u1" });
    expect(listUsers).toHaveBeenCalledWith("2026-12-01T10:00:00.000Z_u1", expect.anything());
    expect(html).toContain('href="/users"');
    expect(html).toContain("pages.first");
    expect(html).not.toContain("pages.next");
  });

  it("ignores a repeated cursor parameter", async () => {
    listUsers.mockResolvedValue(page(null));
    await render({ cursor: ["a", "b"] });
    expect(listUsers).toHaveBeenCalledWith(undefined, expect.anything());
  });

  it.each([
    ["invalid", "list.invalidCursor"],
    ["unavailable", "errors.unavailable"],
    ["forbidden", "errors.forbidden"],
  ])("says why the list failed (%s)", async (error, key) => {
    listUsers.mockResolvedValue({ ok: false, error });
    const html = await render({});
    expect(html).toContain(key);
    expect(html).toContain('role="alert"');
    expect(UsersScreen).not.toHaveBeenCalled();
  });
});

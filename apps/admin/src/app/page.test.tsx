import type { BetaOverview } from "@smart-bet/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../messages/ru.json" with { type: "json" };

const requireAdmin = vi.hoisted(() => vi.fn());
const getSession = vi.hoisted(() => vi.fn());
const isFlagOn = vi.hoisted(() => vi.fn());
const getBetaOverview = vi.hoisted(() => vi.fn());
const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@smart-bet/web-platform/server", () => ({ apiRequest }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("next-intl", async (original) => {
  const intl = await original<typeof import("next-intl")>();
  return {
    ...intl,
    useTranslations: (namespace: string) =>
      namespace === "BetaOverview"
        ? intl.createTranslator({ locale: "ru", messages, namespace })
        : (key: string) => key,
  };
});
vi.mock("../config.ts", () => ({ adminConfig: () => ({ apiUrl: "http://api.test" }) }));
vi.mock("../features/access/admin-gate.ts", () => ({ requireAdmin }));
vi.mock("../features/access/session.ts", () => ({ getSession }));
vi.mock("../features/beta-overview/api.ts", () => ({ getBetaOverview }));
vi.mock("../flags.ts", () => ({ isFlagOn }));

const { default: AdminHomePage } = await import("./page.tsx");

beforeEach(() => {
  requireAdmin.mockReset();
  getSession.mockReset();
  isFlagOn.mockReset();
  getBetaOverview.mockReset();
  apiRequest.mockReset();
});

const LINKS = ['href="/users"', 'href="/audit"', 'href="/feedback"', 'href="/data-health"'];
const { BetaOverview: text } = messages;
const overview = {
  freshness: {
    status: "available",
    value: { newestImportAt: "2026-12-10T11:10:00Z", stale: true },
  },
  signedIn: { status: "available", value: 1234 },
  pendingInvites: { status: "available", value: 0 },
  newFeedback: { status: "unavailable" },
  appliedFilters: { status: "available", value: 1234 },
} satisfies BetaOverview;

describe("the admin home page", () => {
  it("renders nothing and asks for nothing else when the admin check redirects", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(AdminHomePage()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(getSession).not.toHaveBeenCalled();
    expect(isFlagOn).not.toHaveBeenCalled();
    expect(apiRequest).not.toHaveBeenCalled();
    expect(getBetaOverview).not.toHaveBeenCalled();
  });

  it("renders for an admin, with a way to sign out", async () => {
    requireAdmin.mockResolvedValue({ id: "u1", role: "admin" });
    getSession.mockResolvedValue({ user: { email: "ann@example.com" } });
    isFlagOn.mockImplementation(async (flag) => flag === "accounts");
    const html = renderToStaticMarkup(await AdminHomePage());
    expect(html).toContain('<nav aria-label="navigation"');
    for (const key of [
      "title",
      "signedInAs",
      "signOut",
      "usersLink",
      "auditLink",
      "feedbackLink",
      "dataHealthLink",
    ])
      expect(html).toContain(key);
    for (const link of LINKS) expect(html).toContain(link);
    expect(isFlagOn).toHaveBeenCalledWith("accounts");
    expect(isFlagOn).toHaveBeenCalledWith("betaOverview");
    expect(html).not.toContain(text.title);
    expect(apiRequest).not.toHaveBeenCalled();
    expect(getBetaOverview).not.toHaveBeenCalled();
  });

  it("hides the links to pages behind the accounts flag while it is off", async () => {
    requireAdmin.mockResolvedValue({ id: "u1", role: "admin" });
    getSession.mockResolvedValue({ user: { email: "ann@example.com" } });
    isFlagOn.mockImplementation(async (flag) => flag === "betaOverview");
    const html = renderToStaticMarkup(await AdminHomePage());
    expect(html).toContain("signOut");
    for (const link of LINKS) expect(html).not.toContain(link);
    expect(html).not.toContain(text.title);
    expect(getBetaOverview).not.toHaveBeenCalled();
  });

  it("renders all five cards with localized values and independent availability", async () => {
    requireAdmin.mockResolvedValue({ id: "u1", role: "admin" });
    isFlagOn.mockResolvedValue(true);
    const request = { cookie: "session=s" };
    apiRequest.mockResolvedValue(request);
    getBetaOverview.mockResolvedValue({ ok: true, data: overview });
    const html = renderToStaticMarkup(await AdminHomePage()).replace(/[\u00a0\u202f]/g, " ");

    expect(getBetaOverview).toHaveBeenCalledExactlyOnceWith({ apiUrl: "http://api.test", request });
    expect(html).toContain(text.title);
    const cards = html.match(/<dt\b.*?<\/div>/g) ?? [];
    expect(cards).toHaveLength(5);
    const expected = [
      [text.freshness, "/data-health", "10.12.2026, 11:10 UTC"],
      [text.signedIn, "/users", "1 234"],
      [text.pendingInvites, "/users", "0"],
      [text.newFeedback, "/feedback?status=new", text.unavailable],
    ] as const;
    for (const [label, href, value] of expected) {
      const card = cards.find((part) => part.includes(label));
      expect(card).toContain(`href="${href}"`);
      expect(card).toContain(`>${value}</dd>`);
    }
    const appliedFilters = cards.find((part) => part.includes(text.appliedFilters));
    expect(appliedFilters).not.toContain("href=");
    expect(appliedFilters).toContain(">1 234</dd>");
    expect(appliedFilters).toContain(text.appliedFiltersSinceRollout);
    expect(cards[0]).toContain(text.stale);

    getBetaOverview.mockResolvedValue({
      ok: true,
      data: {
        ...overview,
        freshness: { status: "available", value: { ...overview.freshness.value, stale: false } },
      },
    });
    expect(renderToStaticMarkup(await AdminHomePage())).not.toContain(text.stale);
  });

  it.each([
    [{ status: "available", value: 0 }, "0"],
    [{ status: "unavailable" }, text.unavailable],
  ] as const)("renders applied filters with source %j as %s", async (appliedFilters, value) => {
    isFlagOn.mockResolvedValue(true);
    const data = { ...overview, appliedFilters } satisfies BetaOverview;
    getBetaOverview.mockResolvedValue({ ok: true, data });

    const html = renderToStaticMarkup(await AdminHomePage());
    const card = html.match(/<dt\b.*?<\/div>/g)?.find((part) => part.includes(text.appliedFilters));
    expect(card).toContain(`>${value}</dd>`);
    expect(card).toContain(text.appliedFiltersSinceRollout);
  });

  it("distinguishes a missing import from an unavailable freshness source", async () => {
    isFlagOn.mockResolvedValue(true);
    getBetaOverview.mockResolvedValue({
      ok: true,
      data: {
        ...overview,
        freshness: { status: "available", value: { newestImportAt: null, stale: true } },
      },
    });
    const card = (html: string) => html.match(/<dt\b.*?<\/div>/g)?.[0];
    expect(card(renderToStaticMarkup(await AdminHomePage()))).toContain(text.neverImported);

    getBetaOverview.mockResolvedValue({
      ok: true,
      data: { ...overview, freshness: { status: "unavailable" } },
    });
    const html = card(renderToStaticMarkup(await AdminHomePage()));
    expect(html).toContain(text.unavailable);
    expect(html).not.toContain(text.neverImported);
    expect(html).not.toContain(text.stale);
  });

  it("keeps admin navigation usable if the overview endpoint fails", async () => {
    isFlagOn.mockResolvedValue(true);
    getBetaOverview.mockResolvedValue({ ok: false, error: "unavailable" });
    const html = renderToStaticMarkup(await AdminHomePage());
    expect(html).toContain("overviewErrors.unavailable");
    expect(html).not.toContain(text.title);
    for (const link of LINKS) expect(html).toContain(link);
  });
});

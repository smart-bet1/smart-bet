import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  invite: vi.fn(),
  resendInvite: vi.fn(),
  changeAccess: vi.fn(),
  setBlocked: vi.fn(),
}));
const request = vi.hoisted(() => ({
  cookie: "session=s",
  origin: "o",
  clientIp: "ip",
  requestId: "r",
}));
vi.mock("./api.ts", () => api);
vi.mock("@smart-bet/web-platform/server", () => ({ apiRequest: async () => request }));
vi.mock("../../config.ts", () => ({
  adminConfig: () => ({ apiUrl: "http://api.test", clientIp: { kind: "local" } }),
}));

const { blockUser, endAccess, inviteUser, resendUserInvite, setLastDay, unblockUser } =
  await import("./actions.ts");

const deps = { apiUrl: "http://api.test", request };

beforeEach(() => {
  for (const call of Object.values(api)) call.mockReset();
});

describe("the server actions", () => {
  it("invite: sends the address and day, and reports the invite", async () => {
    api.invite.mockResolvedValue({ ok: true, accessUntil: null });
    expect(await inviteUser("ann@example.com", "2027-01-31")).toEqual({
      ok: true,
      notice: { action: "invite", email: "ann@example.com", day: null },
    });
    expect(api.invite).toHaveBeenCalledWith(
      { email: "ann@example.com", accessUntil: "2027-01-31" },
      deps,
    );
  });

  it("resend: sends the invite's ID and new day, and reports the resend", async () => {
    api.resendInvite.mockResolvedValue({ ok: true, accessUntil: null });
    expect(await resendUserInvite("i1", "eve@example.com", "2027-02-28")).toEqual({
      ok: true,
      notice: { action: "resend", email: "eve@example.com", day: null },
    });
    expect(api.resendInvite).toHaveBeenCalledWith({ id: "i1", accessUntil: "2027-02-28" }, deps);
  });

  it("set the last day: reports the day the API stored, not the one typed", async () => {
    api.changeAccess.mockResolvedValue({ ok: true, accessUntil: "2027-04-01T00:00:00.000Z" });
    expect(await setLastDay("u1", "ann@example.com", "2027-03-30")).toEqual({
      ok: true,
      notice: { action: "setLastDay", email: "ann@example.com", day: "2027-03-31" },
    });
    expect(api.changeAccess).toHaveBeenCalledWith(
      { id: "u1", change: { until: "2027-03-30" } },
      deps,
    );
  });

  it("end access: sends the end, and reports it", async () => {
    api.changeAccess.mockResolvedValue({ ok: true, accessUntil: "2026-12-08T10:00:00.000Z" });
    expect(await endAccess("u1", "ann@example.com")).toEqual({
      ok: true,
      notice: { action: "endAccess", email: "ann@example.com", day: null },
    });
    expect(api.changeAccess).toHaveBeenCalledWith({ id: "u1", change: { end: true } }, deps);
  });

  it.each([
    ["block", blockUser, true],
    ["unblock", unblockUser, false],
  ] as const)("%s: sends the account's ID, and reports it", async (action, run, blocked) => {
    api.setBlocked.mockResolvedValue({ ok: true, accessUntil: null });
    expect(await run("u1", "ann@example.com")).toEqual({
      ok: true,
      notice: { action, email: "ann@example.com", day: null },
    });
    expect(api.setBlocked).toHaveBeenCalledWith({ id: "u1", blocked }, deps);
  });

  it.each([
    ["invite", () => inviteUser("ann@example.com", "2027-01-31"), api.invite],
    ["resend", () => resendUserInvite("i1", "e@x.y", "2027-01-31"), api.resendInvite],
    ["set the last day", () => setLastDay("u1", "e@x.y", "2027-01-31"), api.changeAccess],
    ["end access", () => endAccess("u1", "e@x.y"), api.changeAccess],
    ["block", () => blockUser("u1", "e@x.y"), api.setBlocked],
    ["unblock", () => unblockUser("u1", "e@x.y"), api.setBlocked],
  ])("%s: passes the API's refusal on as its message key", async (_name, run, call) => {
    call.mockResolvedValue({ ok: false, error: "inviteReplaced" });
    expect(await run()).toEqual({ ok: false, error: "inviteReplaced" });
  });
});

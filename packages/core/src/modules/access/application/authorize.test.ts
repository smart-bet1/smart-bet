import { describe, expect, it } from "vitest";
import { authorize } from "./authorize.ts";

describe("authorize", () => {
  it("rejects a request without a session", () => {
    expect(authorize(null, "users.invite")).toEqual({ ok: false, reason: "unauthenticated" });
  });

  it("rejects a user without the permission", () => {
    expect(authorize({ id: "u", role: "user" }, "users.invite")).toEqual({
      ok: false,
      reason: "forbidden",
    });
  });

  it("lets an admin invite", () => {
    const admin = { id: "a", role: "admin" } as const;
    expect(authorize(admin, "users.invite")).toEqual({ ok: true, user: admin });
  });
});

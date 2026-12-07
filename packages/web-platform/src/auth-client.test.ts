import { afterEach, describe, expect, it, vi } from "vitest";
import { postAuth } from "./auth-client.ts";

const toError = (status: number, body: unknown) => ({ status, body });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("postAuth", () => {
  it("posts JSON to the frontend's own /api/auth", async () => {
    const get = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({}));
    vi.stubGlobal("fetch", get);

    expect(await postAuth("sign-in/email", { email: "a@example.com" }, toError)).toEqual({
      ok: true,
    });
    const [url, init] = get.mock.calls[0] ?? [];
    expect(url).toBe("/api/auth/sign-in/email");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
    expect(init?.body).toBe('{"email":"a@example.com"}');
  });

  it("hands a failed answer's status and body to the app's mapping", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ code: "X" }, { status: 401 })),
    );
    expect(await postAuth("sign-out", {}, toError)).toEqual({
      ok: false,
      error: { status: 401, body: { code: "X" } },
    });
  });

  it("reports no answer as status 0", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    expect(await postAuth("sign-out", {}, toError)).toEqual({
      ok: false,
      error: { status: 0, body: null },
    });
  });
});

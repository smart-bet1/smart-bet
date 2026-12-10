import { API_ERROR_CODES } from "@smart-bet/contracts";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { Refusal } from "../errors/index.ts";
import { onRefusal, refusalResponse } from "./index.ts";

class WriteRefused extends Refusal<"missing" | "conflict"> {}
class OtherRefused extends Refusal<"missing"> {}

const writeRefusal = onRefusal(WriteRefused, {
  missing: { status: 404, code: API_ERROR_CODES.NOT_FOUND },
});
const otherRefusal = onRefusal(OtherRefused, {
  missing: { status: 400, code: API_ERROR_CODES.BAD_REQUEST },
});

describe("refusalResponse", () => {
  it.each([
    [new WriteRefused("missing", "No account has this ID"), 404, "NOT_FOUND"],
    [new OtherRefused("missing", "No date was supplied"), 400, "BAD_REQUEST"],
  ] as const)(
    "renders %s using its own class map and exact message",
    async (error, status, code) => {
      const app = new Hono().get("/", (c) => refusalResponse(c, error, writeRefusal, otherRefusal));
      const response = await app.request("/");

      expect(response.status).toBe(status);
      expect(await response.text()).toBe(JSON.stringify({ code, message: error.message }));
    },
  );

  it.each([
    new OtherRefused("missing", "Wrong class"),
    new WriteRefused("conflict", "Not in route map"),
    new Error("Unexpected"),
  ])("rethrows %s unchanged when the route does not handle it", async (error) => {
    const app = new Hono().get("/", (c) => refusalResponse(c, error, writeRefusal));
    app.onError((caught) => {
      expect(caught).toBe(error);
      throw caught;
    });

    await expect(Promise.resolve().then(() => app.request("/"))).rejects.toBe(error);
  });
});

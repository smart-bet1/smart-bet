import { describe, expect, it } from "vitest";
import { errorKeyByCode } from "./error-keys.ts";

const errorKey = errorKeyByCode({ BAD_REQUEST: "invalid", ITEM_GONE: "gone" });

describe("errorKeyByCode", () => {
  it.each([
    [0, null, "unavailable"],
    [500, { code: "ITEM_GONE" }, "unavailable"],
    [503, null, "unavailable"],
    [401, { code: "ITEM_GONE" }, "signedOut"],
    [403, { code: "ITEM_GONE" }, "forbidden"],
    [400, { code: "BAD_REQUEST" }, "invalid"],
    [409, { code: "ITEM_GONE", message: "x" }, "gone"],
    [404, { code: "ITEM_GONE" }, "gone"],
    [404, null, "unavailable"],
    [404, { code: "SOMETHING_ELSE" }, "unavailable"],
    [409, { code: "SOMETHING_ELSE" }, "unexpected"],
    [400, null, "unexpected"],
    [422, "not an object", "unexpected"],
  ] as const)("maps %i with %j to %s", (status, body, key) => {
    expect(errorKey(status, body)).toBe(key);
  });

  it("reads a code that is not a string as text", () => {
    expect(errorKeyByCode({ "42": "answer" })(409, { code: 42 })).toBe("answer");
  });
});

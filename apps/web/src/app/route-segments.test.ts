import { readdirSync } from "node:fs";
import { isSecretParam } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";

// Feedback stores a page's path as it is and drops secrets from the query only, so no page route
// may carry a secret in a path segment: a token belongs in the query, e.g. /invite?token=.

const dynamicSegments = readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" })
  .flatMap((path) => path.split(/[/\\]/))
  .flatMap((segment) => segment.match(/^\[{1,2}(?:\.\.\.)?([^\]]+)\]{1,2}$/)?.[1] ?? []);

describe("page routes", () => {
  it("name no dynamic segment after a secret", () => {
    expect(dynamicSegments.filter(isSecretParam)).toEqual([]);
  });

  it("are checked by this test: the auth proxy's catch-all segment is found", () => {
    expect(dynamicSegments).toContain("path");
  });
});

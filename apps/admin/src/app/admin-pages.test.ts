import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// docs/adr/007-admin-app.md, "Sessions": every admin page, not only a shared layout, runs the
// admin check before anything else. Pages are enumerated from the app directory, so a new page
// that skips the check fails here.

/** Pages a visitor without an admin session must reach. */
const OUTSIDE_CHECK = ["sign-in/page.tsx"];

const pages = readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" })
  .map((path) => path.split("\\").join("/"))
  .filter((path) => /(?:^|\/)page\.[jt]sx?$/.test(path));

// The page component's body starts with the check: nothing renders or loads before it.
const CHECK_FIRST =
  /export default async function \w*\([^)]*\)[^{]*\{\s*(?:const \w+ = )?await requireAdmin\(\);/;
const IMPORTS_CHECK =
  /import \{[^}]*\brequireAdmin\b[^}]*\} from "[./]+\/features\/access\/admin-gate\.ts";/;

describe("admin pages", () => {
  it("are found, the sign-in page among them", () => {
    expect(pages).toContain("page.tsx");
    expect(pages).toEqual(expect.arrayContaining(OUTSIDE_CHECK));
  });

  it.each(pages.filter((page) => !OUTSIDE_CHECK.includes(page)))(
    "%s runs the admin check first",
    (page) => {
      const source = readFileSync(join(import.meta.dirname, page), "utf8");
      expect(source).toMatch(IMPORTS_CHECK);
      expect(source).toMatch(CHECK_FIRST);
    },
  );

  it("catches a page that renders before the check", () => {
    const source = [
      'import { requireAdmin } from "../features/access/admin-gate.ts";',
      "export default async function Page() {",
      "  const rows = await loadRows();",
      "  await requireAdmin();",
      "}",
    ].join("\n");
    expect(source).not.toMatch(CHECK_FIRST);
  });
});

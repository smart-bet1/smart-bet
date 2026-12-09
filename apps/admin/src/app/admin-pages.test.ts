import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// docs/adr/007-admin-app.md, "Sessions": every admin page, not only a shared layout, runs the
// admin check before anything else, and so does its metadata. Files are enumerated from the app
// directory, so a new page or route handler that skips the check fails here.

/** Pages a visitor without an admin session must reach. */
const OUTSIDE_CHECK = ["sign-in/page.tsx"];
/** Route handlers have no admin check of their own; only the auth proxy may exist. */
const ALLOWED_ROUTES = ["api/auth/[...path]/route.ts"];

const files = readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" }).map((path) =>
  path.split("\\").join("/"),
);
const named = (name: string) =>
  files.filter((path) => new RegExp(`(?:^|/)${name}\\.[jt]sx?$`).test(path));
const pages = named("page");
const routes = named("route");
const layouts = named("layout");

/** Next renders a layout in parallel with its page, before the page's admin check can stop it. */
const ALLOWED_LAYOUTS = ["layout.tsx"];
const API_CALL =
  /\b(?:apiClient|apiReadHeaders|apiRequest|checkAdmin|requireAdmin|readSession|getSession|fetch)\b/;

// The function's body starts with the check: nothing renders or loads before it.
const checkFirst = (declaration: string) =>
  new RegExp(`${declaration}\\([^)]*\\)[^{]*\\{\\s*(?:const \\w+ = )?await requireAdmin\\(\\);`);
const PAGE_CHECK_FIRST = checkFirst("export default async function \\w*");
const METADATA_CHECK_FIRST = checkFirst("export async function generateMetadata");
const IMPORTS_CHECK =
  /import \{[^}]*\brequireAdmin\b[^}]*\} from "[./]+\/features\/access\/admin-gate\.ts";/;

const sourceOf = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8");

/** Problems in a gated page's source. */
function problems(source: string): string[] {
  const found: string[] = [];
  if (!IMPORTS_CHECK.test(source)) found.push("does not import requireAdmin");
  if (!PAGE_CHECK_FIRST.test(source)) found.push("does not run the admin check first");
  if (/\bgenerateMetadata\b/.test(source) && !METADATA_CHECK_FIRST.test(source))
    found.push("generateMetadata does not run the admin check first");
  return found;
}

describe("admin pages", () => {
  it("keeps the audit and feedback client boundaries on interactive leaves", () => {
    const clientDirective = /^\s*["']use client["'];?/m;
    for (const base of [
      "../features/audit/audit-screen.tsx",
      "../features/feedback/feedback-screen.tsx",
      "../features/feedback/feedback-report.tsx",
    ]) {
      expect(sourceOf(base), base).not.toMatch(clientDirective);
    }
    for (const leaf of [
      "../features/audit/audit-grid.tsx",
      "../features/feedback/feedback-grid.tsx",
      "../features/feedback/status-control.tsx",
    ]) {
      expect(sourceOf(leaf), leaf).toMatch(clientDirective);
    }
  });

  it("are found, the sign-in page among them", () => {
    expect(pages).toContain("page.tsx");
    expect(pages).toEqual(expect.arrayContaining(OUTSIDE_CHECK));
  });

  it.each(pages.filter((page) => !OUTSIDE_CHECK.includes(page)))(
    "%s runs the admin check first",
    (page) => {
      expect(problems(sourceOf(page))).toEqual([]);
    },
  );

  it("have no layout but the root one, and it asks the API nothing", () => {
    expect(layouts).toEqual(ALLOWED_LAYOUTS);
    for (const layout of layouts) expect(sourceOf(layout)).not.toMatch(API_CALL);
  });

  it("catches a layout that asks the API", () => {
    for (const call of ["await getSession()", "apiClient<X>(url)", 'await fetch("/x")'])
      expect(call).toMatch(API_CALL);
    expect('import "@smart-bet/ui/globals.css";').not.toMatch(API_CALL);
  });

  it("include no route handler other than the auth proxy", () => {
    expect(routes).toEqual(ALLOWED_ROUTES);
  });

  it("catches a page that loads data before the check", () => {
    const source = [
      'import { requireAdmin } from "../features/access/admin-gate.ts";',
      "export default async function Page() {",
      "  const rows = await loadRows();",
      "  await requireAdmin();",
      "}",
    ].join("\n");
    expect(problems(source)).toEqual(["does not run the admin check first"]);
  });

  it("catches metadata built before the check", () => {
    const page = [
      'import { requireAdmin } from "../features/access/admin-gate.ts";',
      "export default async function Page() {",
      "  await requireAdmin();",
      "}",
    ];
    const unchecked =
      "export async function generateMetadata() {\n  return { title: await t() };\n}";
    const checked =
      "export async function generateMetadata() {\n  await requireAdmin();\n  return {};\n}";
    const arrow = "export const generateMetadata = async () => ({ title: await t() });";
    expect(problems([...page, unchecked].join("\n"))).toEqual([
      "generateMetadata does not run the admin check first",
    ]);
    expect(problems([...page, arrow].join("\n"))).toEqual([
      "generateMetadata does not run the admin check first",
    ]);
    expect(problems([...page, checked].join("\n"))).toEqual([]);
  });
});

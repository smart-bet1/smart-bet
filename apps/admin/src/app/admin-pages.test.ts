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

// docs/adr/004-platform-code-and-flag-delivery.md, "Feature flags end to end": a link to a page
// behind a flag is shown only while the flag is on. A file that links to one checks the flag with
// isFlagOn, or sits behind it: it calls requireFlag, or only pages that call it import the file
// directly. Only literal links are seen (href or pathname strings), not router.push or constants;
// dynamic routes such as /feedback/[id] are not checked.
const FLAG_CALL = /\brequireFlag\("([\w-]+)"\)/g;
type FlaggedRoute = { route: string; flag: string };

const FLAG_USE = /\b(?:isFlagOn|requireFlag)\("([\w-]+)"\)/g;
const namesIn = (source: string, call: RegExp) =>
  [...source.matchAll(call)].flatMap(([, name]) => (name ? [name] : []));
const flagsRequiredBy = (source: string) => namesIn(source, FLAG_CALL);

/** Static routes of pages behind a flag: "users/page.tsx" calling requireFlag("x") is /users. */
function flaggedRoutes(pageSources: Record<string, string>): FlaggedRoute[] {
  return Object.entries(pageSources).flatMap(([page, source]) => {
    const route = `/${page.replace(/(?:^|\/)page\.[jt]sx?$/, "")}`;
    if (route.includes("[")) return [];
    return flagsRequiredBy(source).map((flag) => ({ route, flag }));
  });
}

/** Flags a file is behind or checks: its own calls, or a flag every one of its importers requires. */
function flagsChecked(source: string, importerSources: string[]): Set<string> {
  const own = namesIn(source, FLAG_USE);
  const [first, ...rest] = importerSources.map(flagsRequiredBy);
  const inherited = first?.filter((flag) => rest.every((flags) => flags.includes(flag))) ?? [];
  return new Set([...own, ...inherited]);
}

/** Links in a source file to a flagged route whose flag it does not check. */
function unguardedLinks(source: string, routes: FlaggedRoute[], checked: Set<string>): string[] {
  return routes
    .filter(({ route }) =>
      new RegExp(`(?:href=(?:"|\\{[\`"])|pathname:\\s*["\`])${route}/?(?:[?#"\`])`).test(source),
    )
    .filter(({ flag }) => !checked.has(flag))
    .map(({ route, flag }) => `links to ${route} without checking "${flag}"`);
}

const srcDir = join(import.meta.dirname, "..");
const sourceFiles = readdirSync(srcDir, { recursive: true, encoding: "utf8" })
  .map((path) => path.split("\\").join("/"))
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path));
const sources = new Map(
  sourceFiles.map((file) => [file, readFileSync(join(srcDir, file), "utf8")]),
);
const srcOf = (file: string) => sources.get(file) ?? "";
// By file name, not resolved path: a same-named file elsewhere only makes the check stricter.
const importersOf = (file: string) =>
  [...sources.values()].filter((source) => source.includes(`/${file.split("/").pop()}"`));

/** Problems in a gated page's source. */
function problems(source: string): string[] {
  const found: string[] = [];
  if (!IMPORTS_CHECK.test(source)) found.push("does not import requireAdmin");
  if (!PAGE_CHECK_FIRST.test(source)) found.push("does not run the admin check first");
  if (/\bgenerateMetadata\b/.test(source) && !METADATA_CHECK_FIRST.test(source))
    found.push("generateMetadata does not run the admin check first");
  return found;
}

const flagged = flaggedRoutes(
  Object.fromEntries(pages.map((page) => [page, srcOf(`app/${page}`)])),
);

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

  it("are found behind the accounts flag", () => {
    expect(flagged).toEqual(
      expect.arrayContaining(
        ["/users", "/audit", "/feedback"].map((route) => ({ route, flag: "accounts" })),
      ),
    );
  });

  it("link to a page behind a flag only where the flag is checked", () => {
    const found = sourceFiles.flatMap((file) => {
      const source = srcOf(file);
      const checked = flagsChecked(source, importersOf(file));
      return unguardedLinks(source, flagged, checked).map((problem) => `${file} ${problem}`);
    });
    expect(found).toEqual([]);
  });

  it("catches a link to a flagged page that does not check the flag", () => {
    const routes = [{ route: "/users", flag: "accounts" }];
    const link = '<Link href="/users">Users</Link>';
    const none = new Set<string>();
    expect(unguardedLinks(link, routes, none)).toEqual([
      'links to /users without checking "accounts"',
    ]);
    expect(
      unguardedLinks("<Link href={`/users?cursor=next`}>Next</Link>", routes, none),
    ).toHaveLength(1);
    for (const other of [
      '<Link href={{ pathname: "/users", query }}>',
      '<Link href={"/users"}>',
      '<Link href="/users/">',
    ])
      expect(unguardedLinks(other, routes, none)).toHaveLength(1);
    expect(unguardedLinks('<Link href="/users-old">x</Link>', routes, none)).toEqual([]);
    expect(unguardedLinks(link, routes, new Set(["accounts"]))).toEqual([]);
  });

  it("counts a flag as checked by a file's own call or by every page that imports it", () => {
    const behind = 'await requireFlag("accounts");';
    expect(flagsChecked('await isFlagOn("accounts");', [])).toEqual(new Set(["accounts"]));
    expect(flagsChecked(behind, [])).toEqual(new Set(["accounts"]));
    expect(flagsChecked("", [behind, behind])).toEqual(new Set(["accounts"]));
    expect(flagsChecked("", [behind, "await requireAdmin();"])).toEqual(new Set());
    expect(flagsChecked('await isFlagOn("other");', [])).toEqual(new Set(["other"]));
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

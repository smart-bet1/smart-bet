// Proves scripts/check-colors.mjs fails on each kind of raw colour and passes on token classes.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = join(dirname(fileURLToPath(import.meta.url)), "check-colors.mjs");
let root: string | undefined;

function check(files: Record<string, string>) {
  root = mkdtempSync(join(tmpdir(), "check-colors-"));
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), source);
  }
  const result = spawnSync(process.execPath, [script, root], { encoding: "utf8" });
  return { status: result.status, output: result.stdout + result.stderr };
}

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

describe("check-colors", () => {
  it.each([
    ["hex in a class", 'export const A = () => <div className="bg-[#16a34a]" />;', "hex colour"],
    ["hex in a style", 'export const s = { color: "#fff" };', "hex colour"],
    ["colour function", 'export const s = { color: "rgb(0 0 0)" };', "colour function"],
    ["oklch", 'export const s = "oklch(0.5 0.1 120)";', "colour function"],
    ["palette class", 'export const c = "bg-green-600 text-white";', "Tailwind palette colour"],
    ["palette with variant", 'export const c = "hover:border-zinc-200";', "Tailwind palette"],
  ])("fails on a %s", (_case, source, rule) => {
    const { status, output } = check({ "packages/ui/src/bad.tsx": source });
    expect(status).toBe(1);
    expect(output).toContain(rule);
    expect(output).toContain("packages/ui/src/bad.tsx:1");
  });

  it("scans apps/web CSS too", () => {
    const { status, output } = check({ "apps/web/src/app/page.css": ".x { color: #000; }" });
    expect(status).toBe(1);
    expect(output).toContain("apps/web/src/app/page.css:1");
  });

  it("scans apps/admin too", () => {
    const { status, output } = check({
      "apps/admin/src/app/page.tsx": 'export const c = "bg-red-600";',
    });
    expect(status).toBe(1);
    expect(output).toContain("apps/admin/src/app/page.tsx:1");
  });

  it.each([
    ["packages/ui/src/bad.css", ".x { color: red; }", "red"],
    ["packages/ui/src/bad.css", ".x { background: white }", "white"],
    ["packages/ui/src/bad.css", ".x { border: 1px solid Black; }", "Black"],
    ["packages/ui/src/bad.tsx", 'export const A = () => <p style={{ color: "red" }} />;', "red"],
    ["packages/ui/src/bad.tsx", "const s = { backgroundColor: 'rebeccapurple' };", "rebeccapurple"],
    ["packages/ui/src/bad.tsx", 'export const A = () => <svg fill="red" stroke="white" />;', "red"],
    [
      "packages/ui/src/bad.tsx",
      'export const A = () => <svg fill="red" stroke="white" />;',
      "white",
    ],
    ["packages/ui/src/bad.tsx", '<stop stopColor="navy" />', "navy"],
    ["packages/ui/src/bad.tsx", 'const s = { borderTop: "1px solid red" };', "red"],
    ["packages/ui/src/bad.tsx", 'const s = { textDecoration: "underline red" };', "red"],
    ["packages/ui/src/bad.tsx", 'const s = { scrollbarColor: "red blue" };', "blue"],
    ["packages/ui/src/bad.tsx", 'const s = { borderBlockStartColor: "red" };', "red"],
    ["packages/ui/src/bad.tsx", 'const s = { WebkitTextFillColor: "red" };', "red"],
    [
      "packages/ui/src/bad.tsx",
      'const s = { backgroundImage: "linear-gradient(red, blue)" };',
      "red",
    ],
  ])("fails on a named colour in %s: %s", (path, source, word) => {
    const { status, output } = check({ [path]: source });
    expect(status).toBe(1);
    expect(output).toContain(`${path}:1: named colour "${word}"`);
  });

  it("keeps line numbers right after a multi-line CSS comment", () => {
    const { status, output } = check({
      "packages/ui/src/bad.css": "/*\n * notes\n */\n.x { color: red; }",
    });
    expect(status).toBe(1);
    expect(output).toContain('packages/ui/src/bad.css:4: named colour "red"');
  });

  it("allows colour keywords and names that are not colour values", () => {
    const { status, output } = check({
      "packages/ui/src/ok.css": [
        ".a { color: currentColor; background: transparent; }",
        ".b { border-color: inherit; outline-color: initial; fill: unset; }",
        ".c { background: url(red.png); }",
        ".red { display: block; }",
        "/* a comment that says background: white */",
        "/*",
        " * color: red;",
        " */",
      ].join("\n"),
      "packages/ui/src/ok.tsx": [
        'export const A = () => <p style={{ color: "currentColor", background: "transparent" }} />;',
        'export const v = { outline: "border border-input bg-background", tone: "red" };',
        'export const B = () => <svg fill="currentColor" stroke="none" color="inherit" />;',
        'export const labels = { colorLabel: "Red", borderLabel: "White" };',
        'export const C = () => <div data-color="red" data-fill="white" />;',
      ].join("\n"),
    });
    expect(output).toContain("no raw colour values");
    expect(status).toBe(0);
  });

  it("passes on token classes and allows colour values in the token stylesheet", () => {
    const { status, output } = check({
      "packages/ui/src/styles/globals.css": ":root { --win: #15803d; }",
      "packages/ui/src/ok.tsx": [
        'export const c = "bg-win text-win-foreground border-border-strong bg-row-current";',
        'export const d = "text-muted-foreground hover:bg-accent focus-visible:ring-ring";',
        'export const href = "#results"; // an anchor, not a colour',
      ].join("\n"),
    });
    expect(output).toContain("no raw colour values");
    expect(status).toBe(0);
  });
});

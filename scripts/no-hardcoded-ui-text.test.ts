// Proves the Biome plugin biome-plugins/no-hardcoded-ui-text.grit flags hard-coded user-facing
// text in components and stays quiet on catalogue lookups, class names and non-text content.
// Runs the real biome.json in a temporary copy of the repo layout.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const biome = join(repo, "node_modules/.bin/biome");

type Case = { name: string; file?: string; jsx: string; flagged: boolean };

const CASES: Case[] = [
  { name: "JSX text", jsx: "<p>Привет</p>", flagged: true },
  { name: "Latin JSX text", jsx: "<h1>Smart Bet</h1>", flagged: true },
  { name: "string literal child", jsx: '<p>{"Прибыль"}</p>', flagged: true },
  { name: "template literal child", jsx: "<p>{`Прибыль`}</p>", flagged: true },
  { name: "ternary branch", jsx: '<p>{ok ? "да" : t("no")}</p>', flagged: true },
  { name: "&& branch", jsx: '<p>{ok && "нет данных"}</p>', flagged: true },
  { name: "title attribute", jsx: '<p title="Подсказка" />', flagged: true },
  { name: "alt attribute", jsx: '<img alt="логотип" src="/logo.png" />', flagged: true },
  {
    name: "aria-label in braces",
    jsx: '<button type="button" aria-label={"Закрыть"} />',
    flagged: true,
  },
  { name: "placeholder template", jsx: "<input placeholder={`Поиск`} />", flagged: true },
  {
    name: "text in packages/ui",
    file: "packages/ui/src/button.tsx",
    jsx: '<button type="button">Сохранить</button>',
    flagged: true,
  },
  { name: "catalogue lookup", jsx: '<p title={t("hint")}>{t("title")}</p>', flagged: false },
  {
    name: "className and data attributes",
    jsx: '<p className="text-sm" data-testid="odds" />',
    flagged: false,
  },
  {
    name: "punctuation, numbers, whitespace",
    jsx: '<p> — : 1.85 {" "}{"—"}{42}{"1.85"}</p>',
    flagged: false,
  },
  { name: "HTML entity", jsx: "<p>&nbsp;&mdash;</p>", flagged: false },
  { name: "formatted value", jsx: '<p>{formatOdds("1.85")}</p>', flagged: false },
  { name: "test file", file: "apps/web/src/page.test.tsx", jsx: "<p>Привет</p>", flagged: false },
  {
    name: "outside the scanned folders",
    file: "apps/api/src/mail.tsx",
    jsx: "<p>Привет</p>",
    flagged: false,
  },
];

const fileOf = (c: Case, i: number) => c.file ?? `apps/web/src/case-${i}.tsx`;

let root: string;
let flaggedFiles: Set<string>;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "no-hardcoded-ui-text-"));
  const config = JSON.parse(readFileSync(join(repo, "biome.json"), "utf8"));
  delete config.$schema;
  config.vcs = { enabled: false };
  writeFileSync(join(root, "biome.json"), JSON.stringify(config));
  cpSync(join(repo, "biome-plugins"), join(root, "biome-plugins"), { recursive: true });

  CASES.forEach((c, i) => {
    const file = join(root, fileOf(c, i));
    mkdirSync(dirname(file), { recursive: true });
    const source = [
      "declare const ok: boolean;",
      "declare function t(key: string): string;",
      "declare function formatOdds(value: string): string;",
      `export const C = () => ${c.jsx};`,
      "",
    ].join("\n");
    writeFileSync(file, source);
  });

  const run = spawnSync(
    biome,
    ["lint", "--reporter=json", "--max-diagnostics=none", "--only=plugin", "apps", "packages"],
    { cwd: root, encoding: "utf8" },
  );
  const report = JSON.parse(run.stdout) as {
    diagnostics: { category: string; location: { path: string } }[];
  };
  flaggedFiles = new Set(
    report.diagnostics.filter((d) => d.category === "plugin").map((d) => d.location.path),
  );
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("no-hardcoded-ui-text", () => {
  it.each(CASES.map((c, i) => [c.name, c, i] as const))("%s", (_name, c, i) => {
    expect(flaggedFiles.has(fileOf(c, i))).toBe(c.flagged);
  });
});

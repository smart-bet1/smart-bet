// biome-ignore-all lint/suspicious/noTemplateCurlyInString: fixtures are JSX source with template literals.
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
  { name: "template with a letter chunk", jsx: "<p>{`Счёт ${home}`}</p>", flagged: true },
  { name: "template branch with a letter", jsx: "<p>{ok ? `${home}` : `нет`}</p>", flagged: true },
  {
    name: "text in packages/ui",
    file: "packages/ui/src/button.tsx",
    jsx: '<button type="button">Сохранить</button>',
    flagged: true,
  },
  {
    name: "text in apps/admin",
    file: "apps/admin/src/app/page.tsx",
    jsx: "<h1>Администрирование</h1>",
    flagged: true,
  },
  {
    name: "admin test file",
    file: "apps/admin/src/app/page.test.tsx",
    jsx: "<p>Привет</p>",
    flagged: false,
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
  {
    name: "interpolation-only template",
    jsx: '<p title={`${home}`}>{`${t("a")}`}</p>',
    flagged: false,
  },
  { name: "punctuation-only template", jsx: "<p>{`${home} – ${away}`}</p>", flagged: false },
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

const lint = (...paths: string[]) =>
  spawnSync(
    biome,
    ["lint", "--reporter=json", "--max-diagnostics=none", "--only=plugin", ...paths],
    {
      cwd: root,
      encoding: "utf8",
    },
  );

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
      "declare const home: string;",
      "declare const away: string;",
      "declare function t(key: string): string;",
      "declare function formatOdds(value: string): string;",
      `export const C = () => ${c.jsx};`,
      "",
    ].join("\n");
    writeFileSync(file, source);
  });

  const run = lint("apps", "packages");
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

  it("fails the lint run on a violation and passes on clean code", () => {
    const violation = CASES.findIndex((c) => c.flagged);
    const clean = CASES.findIndex((c) => !c.flagged);
    expect(lint(fileOf(CASES[violation] as Case, violation)).status).not.toBe(0);
    expect(lint(fileOf(CASES[clean] as Case, clean)).status).toBe(0);
  });
});

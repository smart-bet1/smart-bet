#!/usr/bin/env node
// Fails on raw colour values in frontend code: components use design tokens only (ADR-003,
// "Frontend"). The tokens themselves live in TOKENS, the one file allowed to hold colour values.
// Usage: node scripts/check-colors.mjs [repo root]; scripts/check-colors.test.ts proves it fires.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(process.argv[2] ?? join(import.meta.dirname, ".."));
const SCANNED = ["apps/web/src", "packages/ui/src"];
const TOKENS = "packages/ui/src/styles/globals.css";
const EXTENSIONS = /\.(?:[cm]?[jt]sx?|css)$/;

const PALETTE =
  "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|" +
  "pink|rose|slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|black|white";
const COLOR_UTILITIES =
  "bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|decoration|" +
  "divide|placeholder|caret|accent|shadow|inset-shadow|inset-ring|drop-shadow|text-shadow";

const RULES = [
  { name: "hex colour", pattern: /(?<![\w&/])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi },
  {
    name: "colour function",
    pattern:
      /\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color-mix)\(|\bcolor\(\s*(?:srgb|display-p3)/gi,
  },
  {
    name: "Tailwind palette colour",
    pattern: new RegExp(`(?<![\\w-])(?:${COLOR_UTILITIES})-(?:${PALETTE})(?:-\\d{2,3})?\\b`, "g"),
  },
];

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (EXTENSIONS.test(entry)) yield path;
  }
}

const errors = [];
for (const dir of SCANNED) {
  const abs = join(root, dir);
  if (!existsSync(abs)) continue;
  for (const file of walk(abs)) {
    const rel = relative(root, file).split("\\").join("/");
    if (rel === TOKENS) continue;
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        for (const { name, pattern } of RULES) {
          for (const match of line.matchAll(pattern)) {
            errors.push(`${rel}:${i + 1}: ${name} "${match[0]}"`);
          }
        }
      });
  }
}

if (errors.length > 0) {
  console.error(`Raw colour values found; use a design token from ${TOKENS} instead:`);
  for (const error of errors) console.error(`  ${error}`);
  process.exit(1);
}
console.log("check:colors: no raw colour values");

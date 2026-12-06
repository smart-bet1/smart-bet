#!/usr/bin/env node
// Checks relative Markdown links (file and #heading) and ADR file naming. See docs/AGENTS.md.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const skip = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "coverage",
  ".turbo",
  ".worktrees",
  ".claude",
]);
const errors = [];

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (skip.has(entry)) continue;
    const p = join(dir, entry);
    const st = statSync(p, { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) yield* walk(p);
    else if (entry.endsWith(".md")) yield p;
  }
}

const slug = (h) =>
  h
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s/g, "-");
const anchorsCache = new Map();
function anchors(file) {
  if (!anchorsCache.has(file)) {
    const text = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
    anchorsCache.set(file, new Set([...text.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => slug(m[1]))));
  }
  return anchorsCache.get(file);
}

for (const file of walk(root)) {
  const text = readFileSync(file, "utf8")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`\n]*`/g, "");
  for (const [, target] of text.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    const [path, hash] = target.split("#");
    const dest = path ? resolve(dirname(file), decodeURIComponent(path)) : file;
    const rel = relative(root, file);
    if (!existsSync(dest)) {
      errors.push(`${rel}: broken link ${target}`);
      continue;
    }
    if (hash && dest.endsWith(".md") && !anchors(dest).has(hash.toLowerCase()))
      errors.push(`${rel}: missing heading #${hash} in ${relative(root, dest)}`);
  }
}

const adrDir = join(root, "docs/adr");
for (const f of existsSync(adrDir) ? readdirSync(adrDir) : []) {
  if (f !== "TEMPLATE.md" && !/^\d{3}-[a-z0-9-]+\.md$/.test(f))
    errors.push(`docs/adr/${f}: ADR files are NNN-kebab-slug.md`);
}

if (errors.length) {
  console.error(`check:docs failed:\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
console.log("check:docs ok");

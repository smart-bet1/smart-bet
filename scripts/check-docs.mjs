#!/usr/bin/env node
// Checks relative Markdown links (file and #heading), ADR file naming, and the ADR register
// (docs/adr/README.md) against the ADR files and both sides of every amendment. See docs/AGENTS.md.
// Usage: node scripts/check-docs.mjs [repo root]; scripts/check-docs.test.ts proves it fires.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(process.argv[2] ?? join(import.meta.dirname, ".."));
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
const adrFiles = [];
for (const f of existsSync(adrDir) ? readdirSync(adrDir) : []) {
  if (f === "TEMPLATE.md" || f === "README.md") continue;
  if (/^\d{3}-[a-z0-9-]+\.md$/.test(f)) adrFiles.push(f);
  else errors.push(`docs/adr/${f}: ADR files are NNN-kebab-slug.md`);
}
/** "ADR-004" for every ADR named in the text, as a link or bare, in order. */
const adrRefs = (text) => new Set([...text.matchAll(/ADR-(\d{3})/g)].map((m) => `ADR-${m[1]}`));
const stripLinks = (text) => text.replace(/\[(ADR-\d{3})\]\([^)]*\)/g, "$1");
const listed = (set) => [...set].join(", ") || "none";
// In order too: TEMPLATE lists amendments in the order they were made.
const same = (a, b) => listed(a) === listed(b);

// The register holds what an Accepted ADR cannot: its text is frozen except the edits TEMPLATE allows,
// so "Amends" lives in the table and each side of an amendment is checked against the other.
const REGISTER = "docs/adr/README.md";

function readAdr(f) {
  const id = `ADR-${f.slice(0, 3)}`;
  const rel = `docs/adr/${f}`;
  const text = readFileSync(join(adrDir, f), "utf8");
  const title = text.match(/^# (ADR-\d{3}): (.+)$/m);
  if (title?.[1] !== id) errors.push(`${rel}: first heading is not "# ${id}: <title>"`);
  // The status runs from "**Status:**" to the next "**Field:**" line.
  const status = text.match(/^\*\*Status:\*\*([\s\S]*?)(?=^\*\*\w+:\*\*)/m);
  if (!status) errors.push(`${rel}: no **Status:** line followed by **Date:**`);
  // A note after ";" (e.g. which ADR fills a gap this one left open) is neither status nor amendment.
  const [main] = stripLinks(status?.[1] ?? "").split(";");
  const [base, amendedBy = ""] = main.split(/,\s*amended by\s*/i);
  // The top of an ADR, after its status and before its first section, names what it amends.
  const afterStatus = status ? (status.index ?? 0) + status[0].length : 0;
  const head = text.slice(afterStatus).split(/^## /m)[0];
  const headLinks = [...head.matchAll(/\]\((?:[^)]*\/)?(\d{3})-[^)]*\.md[^)]*\)/g)].map(
    (m) => `ADR-${m[1]}`,
  );
  return [
    id,
    {
      rel,
      title: title?.[2].trim() ?? "",
      status: base.replace(/\s+/g, " ").trim(),
      amendedBy: adrRefs(amendedBy),
      headLinks: new Set(headLinks),
      saysAmends: /\bamends\b/i.test(head),
      declared: declaredAmendments(head),
    },
  ];
}

// What an ADR's top names as amended, in the forms the ADRs use: "Amends [ADR-005](…)" or
// "amends ADR-003", and "Amends:" followed by bullets that start with an ADR link. Other links at
// the top may only be context ("as amended by ADR-004", "no tool choice in ADR-002").
function declaredAmendments(head) {
  const declared = [...head.matchAll(/\bamends\s+\[?(ADR-\d{3})/gi)].map((m) => m[1]);
  const list = head.match(/\bamends\b[^\n]*:[ \t]*\n([\s\S]*)/i);
  for (const line of list?.[1].split("\n") ?? []) {
    if (line.trim() && !/^(?:\s*-|\s{2})/.test(line)) break;
    const bullet = line.match(/^\s*-\s*\[(ADR-\d{3})\]/);
    if (bullet) declared.push(bullet[1]);
  }
  return declared;
}

function readRegister(text) {
  const rows = new Map();
  for (const line of text.split("\n")) {
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    const [, id, target] = cells[0]?.match(/^\[(ADR-\d{3})\]\(([^)]*)\)/) ?? [];
    if (!id) continue;
    if (!target.startsWith(`${id.slice(4)}-`))
      errors.push(`${REGISTER}: ${id} links ${target}, not its own file`);
    if (cells.length !== 6) {
      errors.push(
        `${REGISTER}: ${id} needs 6 cells (ADR, title, status, amends, amended by, main topics)`,
      );
      continue;
    }
    if (rows.has(id)) errors.push(`${REGISTER}: ${id} is listed twice`);
    const [, title, status, amends, amendedBy] = cells;
    rows.set(id, {
      title,
      status: stripLinks(status),
      amends: adrRefs(amends),
      amendedBy: adrRefs(amendedBy),
    });
  }
  return rows;
}

function compareRow(id, row, file) {
  if (row.title !== file.title)
    errors.push(`${REGISTER}: ${id} title "${row.title}" differs from ${file.rel} "${file.title}"`);
  if (row.status !== file.status)
    errors.push(
      `${REGISTER}: ${id} status "${row.status}" differs from ${file.rel} "${file.status}"`,
    );
  if (!same(row.amendedBy, file.amendedBy))
    errors.push(
      `${REGISTER}: ${id} "amended by" ${listed(row.amendedBy)} differs from the status line of ${file.rel} (${listed(file.amendedBy)})`,
    );
}

function compareAmendments(id, row, file, rows, files) {
  if (file.saysAmends && row.amends.size === 0)
    errors.push(`${file.rel}: says it amends another ADR, but ${REGISTER} lists none for ${id}`);
  for (const target of file.declared)
    if (!row.amends.has(target))
      errors.push(`${file.rel}: amends ${target}, but ${REGISTER} does not list it for ${id}`);
  for (const target of row.amends) {
    if (!files.has(target)) errors.push(`${REGISTER}: ${id} amends ${target}, which has no file`);
    else if (!rows.get(target)?.amendedBy.has(id))
      errors.push(`${REGISTER}: ${id} amends ${target}, but ${target} is not "amended by" ${id}`);
    if (!file.headLinks.has(target))
      errors.push(`${file.rel}: amends ${target} per ${REGISTER} but does not link it at its top`);
  }
  for (const source of row.amendedBy)
    if (!rows.get(source)?.amends.has(id))
      errors.push(
        `${REGISTER}: ${id} is "amended by" ${source}, but ${source} does not amend ${id}`,
      );
}

function checkRegister() {
  const registerPath = join(root, REGISTER);
  if (!existsSync(registerPath)) {
    errors.push(`${REGISTER}: missing; it lists every ADR`);
    return;
  }
  const files = new Map(adrFiles.map(readAdr));
  const rows = readRegister(readFileSync(registerPath, "utf8"));
  for (const [id, file] of files) {
    const row = rows.get(id);
    if (!row) {
      errors.push(`${REGISTER}: ${id} (${file.rel}) is missing`);
      continue;
    }
    compareRow(id, row, file);
    compareAmendments(id, row, file, rows, files);
  }
  for (const id of rows.keys())
    if (!files.has(id)) errors.push(`${REGISTER}: ${id} is listed but has no file in docs/adr/`);
}

if (adrFiles.length) checkRegister();

if (errors.length) {
  console.error(`check:docs failed:\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
console.log("check:docs ok");

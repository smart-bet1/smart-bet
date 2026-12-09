#!/usr/bin/env node
// Fails on Biome's info-level lint diagnostics. `biome ci --error-on-warnings` exits 0 on them, so
// they only showed as notes in the GitHub diff, where no agent looks; many recommended rules
// (useLiteralKeys, useOptionalChain, …) report at info.
// Biome marks its JSON reporter experimental: if this fails to parse after a Biome upgrade, look here.
// Usage: node scripts/check-lint-infos.mjs [paths…] (default "."), from the directory to lint.
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const biome = join(import.meta.dirname, "../node_modules/.bin/biome");
const paths = process.argv.slice(2);
const result = spawnSync(
  biome,
  ["lint", "--reporter=json", "--no-errors-on-unmatched", ...(paths.length ? paths : ["."])],
  {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  },
);
if (result.error) {
  console.error(`check-lint-infos: could not run Biome: ${result.error.message}`);
  process.exit(1);
}
// Biome may wrap the JSON in terminal escape codes.
const json = result.stdout.slice(result.stdout.indexOf("{"), result.stdout.lastIndexOf("}") + 1);
let report;
try {
  report = JSON.parse(json);
} catch {
  console.error(
    `check-lint-infos: could not read Biome's report\n${result.stdout}${result.stderr}`,
  );
  process.exit(1);
}

const infos = report.diagnostics.filter((d) => d.severity === "info");
// A safeguard in case a reporter caps the list: the summary counts every info.
if (infos.length || report.summary?.infos) {
  const lines = infos.map(
    (d) =>
      `${d.location?.path ?? "?"}:${d.location?.start?.line ?? "?"} ${d.category}: ${d.message}`,
  );
  const more = report.summary.infos - infos.length;
  if (more > 0) lines.push(`…and ${more} more: run biome lint --diagnostic-level=info`);
  console.error(`check-lint-infos: fix these Biome suggestions:\n- ${lines.join("\n- ")}`);
  process.exit(1);
}
console.log("check-lint-infos ok");

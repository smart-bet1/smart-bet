// Business modules live in ./modules/<module>/ (ADR-003, "Modules and Boundaries"); each module's
// public surface is its index.ts, re-exported here when the module is added. Cross-cutting
// infrastructure lives in ./platform/<concern>/ and is imported as
// "@smart-bet/core/platform/<concern>" (docs/adr/004-platform-code-and-flag-delivery.md).
export * from "./modules/access/index.ts";
export * from "./modules/beta-overview/index.ts";
export * from "./modules/entitlements/index.ts";
export * from "./modules/feedback/index.ts";
export * from "./modules/fixtures/index.ts";
export * from "./modules/strategies/index.ts";

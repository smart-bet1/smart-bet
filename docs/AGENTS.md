# Documentation Instructions

These rules apply when creating or changing documents under `docs/` and any `apps/*/docs/` or
`packages/*/docs/`.

## What Is Committed

Canon only — documents that describe the product and system as they are, or decisions taken:

| Kind | Location | Owns |
|---|---|---|
| Product | `docs/product/` | Vision, users, scope, product principles |
| Architecture | `docs/architecture/` | System design as built: components, data flow, boundaries |
| Decisions | `docs/adr/NNN-slug.md` | One decision per file, from `docs/adr/TEMPLATE.md` |
| Terminology | `docs/GLOSSARY.md` | Canonical domain terms (betting, odds, strategies) |

Outlines, specs and plans are not committed; they live in the Linear issue and the PR.
`docs/INDEX.md` is the map of the canon: add a line there only for a new canon document.

## Abstraction Levels

| Type | Allowed | Not allowed |
|---|---|---|
| ADR | Context, options, rationale, consequences | Deployable code, full configs |
| Architecture | Policies, behavior, Mermaid diagrams | Column lists, env var values, secrets |
| Glossary | Definitions, links to sections | Line-number citations |

## Single Source of Truth

Each fact has one home; elsewhere, link to the section instead of copying it. Before changing a
concept that appears in several documents, search for it (`rg "<term>" docs apps packages`),
update every active occurrence, and search again.

## Lifecycle

Delete a document in the PR that makes it obsolete; git history keeps it. No archive folders.
An ADR is never edited after acceptance except to change its status; a new ADR supersedes or
amends it (`docs/adr/TEMPLATE.md`, "Status and lifecycle"). A new ADR adds its row to the
register, `docs/adr/README.md`; an amending one also updates the amended ADR's row and status
line.

## Conventions

- `UPPER_CASE.md` for singleton reference docs, `kebab-case.md` for the rest, `NNN-slug.md` for
  ADRs.
- No hardcoded counts in cross-references; link sections, not line numbers.
- English. User-facing product copy may be in Russian; quote it as such.
- `pnpm check:docs` checks relative links, ADR naming, and that the ADR register agrees with the
  ADR files and records both sides of every amendment. For semantic review use the
  `doc-reviewer` subagent.

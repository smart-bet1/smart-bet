# ADR-001: Agentic-first development workflow

**Status:** Accepted
**Date:** 2026-12-05
**Deciders:** Smart Bet team

## Context

Smart Bet is built mainly by AI coding agents (Claude Code and Codex) directed and reviewed by a
small team. Agents work well when intent is explicit, context is short and checks are
deterministic; they work badly with tribal knowledge, long stale instruction files and
unverifiable claims.

## Options Considered

1. **Ad hoc prompting** — no shared instructions. Fast to start; every session re-learns the
   project and drifts.
2. **Per-tool instruction files** (`CLAUDE.md`, Codex files, Cursor rules maintained separately) —
   duplicated text that diverges.
3. **One canonical instruction tree with tool adapters** — `AGENTS.md` files as the only source,
   thin symlinks or pointer files per tool, policy enforced by scripts.

## Decision

Option 3.

- Root `AGENTS.md` is canonical; `.claude/CLAUDE.md` is a symlink to it. Scoped `AGENTS.md` files
  sit next to the code they govern.
- Shared skills live in `.agents/skills/` with `.claude/skills/` symlinks; subagents live in
  `.claude/agents/` with `.codex/agents/` pointer files.
- Linear (`SMA`) holds intent: every code change starts from an issue with acceptance criteria and
  verification. Plans and specs live in the issue, not in the repository.
- One issue → one branch → one small PR. Agents open PRs; humans merge.
- Deterministic rules are enforced by scripts in CI rather than repeated in prose.

## Consequences

- Positive: every agent session starts from the same short context; instructions cannot diverge
  between tools; reviews are smaller.
- Negative: issue authoring becomes the bottleneck and must be done well; the symlink layout
  needs a checker.

## Enforcement

`pnpm check:agents` (symlinks, Codex counterparts, skill front matter) and `pnpm check:docs`
(links, ADR naming), both run in CI. The PR template asks for a Linear link (not yet checked automatically).

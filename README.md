# Smart Bet

Sports-betting analytics platform (working name): odds history, strategy backtests, alerts and an
AI assistant. A modern, transparent alternative to tools like Bet Baza.

- Product: [docs/product/vision.md](docs/product/vision.md)
- Docs map: [docs/INDEX.md](docs/INDEX.md)
- Agent and contributor rules: [AGENTS.md](AGENTS.md)
- Work tracking: Linear team `SMA`

## Requirements

- Node.js (version in `.nvmrc`) and pnpm (version in `package.json` `packageManager`;
  `corepack enable` installs it).

## Commands

```bash
pnpm install
pnpm check   # agent layout + docs checks (what CI runs)
```

## Working with agents

This repo is built agentic-first (see [ADR-001](docs/adr/001-agentic-first-development.md)).
Claude Code and Codex both read `AGENTS.md`. Typical loop:

1. Shape the work into an `SMA-*` issue (`linear-issue-authoring` skill).
2. Ask the agent to implement it (`linear-dev-flow` skill): branch → code → verify → PR.
3. Review the PR; the agent handles CI and comments (`check-pr` skill). Humans merge.

MCP servers are declared in `.mcp.json`: `linear-smartbet` (authenticate it to the `smart-bet`
workspace on first use) and `context7` (library docs).

## Separate accounts

This project uses its own GitHub and Linear accounts, separate from other work on the same
machine:

- git identity and GitHub credentials for `~/smartBet/` come from an `includeIf` block in
  `~/.gitconfig`, which loads `~/.gitconfig-smartbet`;
- `gh` uses `GH_CONFIG_DIR=~/.config/gh-smartbet` inside this folder (a zsh `chpwd` hook for the
  terminal, `.claude/settings.local.json` `env` for Claude Code). Log in once with
  `GH_CONFIG_DIR=~/.config/gh-smartbet gh auth login`.

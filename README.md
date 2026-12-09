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
pnpm db:up       # start local PostgreSQL 17 (Docker Compose) and wait until it is healthy
pnpm db:migrate  # apply Prisma migrations to DATABASE_URL
pnpm dev         # api :3001, worker, web :3000, admin 127.0.0.1:3002 (watch mode); needs pnpm db:up
pnpm typecheck   # TypeScript 7 in every package
pnpm lint        # Biome: format, lint, import order (`pnpm format` fixes)
pnpm boundaries  # dependency-cruiser: ADR-003 import rules
pnpm test        # Vitest across apps and packages
pnpm test:integration  # *.int.test.ts against the smartbet_test database; needs pnpm db:up
pnpm build       # production build of the web and admin apps
pnpm check       # local gate: repo checks, lint, typecheck, boundaries, unit tests
pnpm check:repo  # agent layout, docs and colour checks only
pnpm db:migrate:new <name>  # create a migration from schema changes, without applying it
pnpm db:down     # stop PostgreSQL; data stays in the Docker volume
```

CI runs `check`, `test:integration` and `build`, with PostgreSQL as a service container, and
`test:e2e` in a separate job. api and worker require `DATABASE_URL` (see `.env.example`). The
Prisma schema and migrations live in `packages/core/prisma/`; `pnpm install` generates the client.
api and worker run TypeScript directly on Node 24, with no build step.

On a research instance, `FLAG_ODDS_INGESTION=true` enables the odds worker after the database
schema is applied. Start it with `pnpm --filter @smart-bet/worker start` and `DATABASE_URL` in the
environment. When enabling the flag in Compose, also set `WORKER_MEM_LIMIT=256m`. The worker queues
the last 12 months on startup and refreshes nearby dates hourly.
See [ADR-011](docs/adr/011-odds-ingestion-pilot.md) for coverage and data semantics.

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

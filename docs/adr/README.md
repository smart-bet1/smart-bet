# Architecture Decision Records

The register of every ADR. New ADRs start from [TEMPLATE.md](TEMPLATE.md); its "Status and
lifecycle" says which ADRs are binding and how an amendment works. Each amending ADR names the
sections it changes at its top.

| ADR | Title | Status | Amends | Amended by | Main topics |
|---|---|---|---|---|---|
| [ADR-001](001-agentic-first-development.md) | Agentic-first development workflow | Accepted | — | — | How agents and humans work, instructions, checks |
| [ADR-002](002-technology-stack.md) | Technology stack | Accepted | — | ADR-004, ADR-011, ADR-012 | Tools for each concern, versions, what is not decided |
| [ADR-003](003-architecture-principles.md) | Architecture principles | Accepted | — | ADR-004, ADR-005, ADR-006, ADR-007, ADR-011 | Modules, layers, data, `asOf`, jobs, API, AI, frontend, config |
| [ADR-004](004-platform-code-and-flag-delivery.md) | Platform code, value libraries in domain, and flag delivery | Accepted | ADR-002, ADR-003 | ADR-007 | Platform code, value libraries, feature flags |
| [ADR-005](005-accounts-and-sessions.md) | Accounts, sessions and invites | Accepted | ADR-003 | ADR-006, ADR-007, ADR-008, ADR-009, ADR-010 | Accounts, auth routes, sessions, invites, roles, mail |
| [ADR-006](006-access-expiry-and-entitlements.md) | Access expiry and the entitlements module | Accepted | ADR-003, ADR-005 | ADR-007 | Access expiry, entitlements |
| [ADR-007](007-admin-app.md) | A separate admin app on its own origin | Accepted | ADR-003, ADR-004, ADR-005, ADR-006 | — | The admin app, `web-platform` |
| [ADR-008](008-blocked-accounts-and-last-sign-in.md) | Blocked accounts and the last sign-in | Accepted | ADR-005 | — | Blocked accounts, last sign-in |
| [ADR-009](009-email-provider.md) | Email provider | Proposed | ADR-005 | — | Email provider, sending in the request |
| [ADR-010](010-session-reads-not-rate-limited.md) | Session reads are not rate-limited | Proposed | ADR-005 | — | Session reads, rate limits |
| [ADR-011](011-odds-collector-ingestion.md) | odds-collector ingests match and odds data, and archived pre-match odds count as known at kickoff | Proposed | ADR-002, ADR-003 | — | Ingestion service, import, `availableAt`, pre-match prices |
| [ADR-012](012-date-picker.md) | Date picker | Proposed | ADR-002 | — | Date picker, react-day-picker, date-fns only through it |

`pnpm check:docs` keeps this table, each ADR's title and status line, and both sides of every
amendment in step: an ADR in "Amends" must link the ADR it amends at its top, and that ADR's
status line must list it as "amended by", in the same order as here. A note after `;` in a status
line (TEMPLATE, "Status and lifecycle") is not an amendment and is not checked.

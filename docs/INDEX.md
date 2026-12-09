# Smart Bet — Documentation

A map of the canon: documents that describe the product and system as they are, and decisions
taken. Plans and specs live in Linear, not here (see [AGENTS.md](AGENTS.md)).

## Start here

1. [product/vision.md](product/vision.md) — what we build, for whom, domain principles
2. [GLOSSARY.md](GLOSSARY.md) — odds, method and metric terms, with formulas
3. [adr/003-architecture-principles.md](adr/003-architecture-principles.md) — architecture principles (code structure, analytics correctness), amended by
   [adr/004-platform-code-and-flag-delivery.md](adr/004-platform-code-and-flag-delivery.md) (platform code, flags) and
   [adr/005-accounts-and-sessions.md](adr/005-accounts-and-sessions.md) (accounts, auth routes, mail); both ADR-003 and ADR-005 are amended by
   [adr/006-access-expiry-and-entitlements.md](adr/006-access-expiry-and-entitlements.md) (access expiry, entitlements);
   ADR-003, ADR-004, ADR-005 and ADR-006 are amended by
   [adr/007-admin-app.md](adr/007-admin-app.md) (the admin app on its own origin); ADR-005 is amended by
   [adr/008-blocked-accounts-and-last-sign-in.md](adr/008-blocked-accounts-and-last-sign-in.md) (blocked accounts, last sign-in),
   [adr/009-email-provider.md](adr/009-email-provider.md) (email provider, sending in the request) and
   [adr/010-session-reads-not-rate-limited.md](adr/010-session-reads-not-rate-limited.md) (session reads not rate-limited)
   See [adr/011-odds-ingestion-pilot.md](adr/011-odds-ingestion-pilot.md) for the PostgreSQL odds worker.
4. [../AGENTS.md](../AGENTS.md) — how agents and humans work in this repo

## Canon map

| Path | Owns |
|---|---|
| [product/vision.md](product/vision.md) | Vision, users, scope phases, domain principles |
| [product/competitor-landscape.md](product/competitor-landscape.md) | Competitor comparison and product research |
| [GLOSSARY.md](GLOSSARY.md) | Canonical terms and metric formulas |
| [AGENTS.md](AGENTS.md) | Rules for writing docs |
| [adr/](adr/) | Architecture Decision Records; new ones from [adr/TEMPLATE.md](adr/TEMPLATE.md) |
| `architecture/` | System design as built (empty until code exists) |

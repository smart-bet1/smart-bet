# ADR-NNN: [Title]

**Status:** Proposed | Accepted | Deprecated | Superseded by ADR-NNN
**Date:** YYYY-MM-DD
**Deciders:** [names]

## Context

[The problem and the forces at play.]

## Options Considered

[Each option with its main trade-offs.]

## Decision

[What we do.]

## Consequences

- Positive: …
- Negative: …

## Enforcement

[How compliance is verified: a checker, lint rule, test, or reviewer agent. "None" is allowed but
must be said.]

---

### When an ADR is required

- Choosing or replacing a framework, datastore, queue or hosting platform
- A new external data provider (sports data, odds feeds) or AI provider
- Auth, payments or subscription model changes
- Changes to how statistics or backtests are computed
- Architectural boundary changes between apps or packages

### Status and lifecycle

- **Proposed** — committed and binding for new code, but still under team discussion. It may be
  edited in place by a PR; agents follow its current text. Changing a Proposed decision means
  editing the ADR in the same PR as (or before) the code that depends on the change.
- **Accepted** — final. Never edited except to change its status. A changed decision is a new ADR
  that supersedes it.
- **Deprecated / Superseded by ADR-NNN** — no longer binding.

Only the team moves an ADR from Proposed to Accepted; agents do not.

# ADR-010: Session reads are not rate-limited

**Status:** Proposed
**Date:** 2026-12-09
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

Amends [ADR-005](005-accounts-and-sessions.md), section "Client IP and rate limits": Better Auth's
`get-session` is exempt from rate limiting. Every other auth route keeps the limits ADR-005 sets.
Where they disagree, this ADR wins.

## Context

ADR-005 leaves every auth route without a rule of its own on Better Auth's general limit (100
requests per 10 s per client IP). Web and admin read the session from `get-session` on every
server render, so one client IP spends that budget on page views. Many users behind one NAT
(an office, a mobile carrier) or one fast user reach it during normal use. With database storage,
each of those reads also updates the same per-IP counter row, so renders from one address queue on
its lock. Found in [SMA-95](https://linear.app/smart-bet/issue/SMA-95).

## Options Considered

- **Keep the general limit and raise it.** Any number is either too low for a shared address or
  too high to slow an attacker on the other routes, and the counter row stays a hot spot.
- **A separate, higher limit for `get-session`.** Still a guess, and still a write per render.
- **No limit on `get-session`.** The request carries a signed session cookie: Better Auth checks
  the signature before it reads the database, and a request without a cookie ends before any
  lookup. A guessed token gains nothing that the signature does not already stop.

## Decision

- `get-session` has no rate limit: its Better Auth rule is off, so it is neither limited nor
  counted.
- Sign-in, sign-up and password reset keep their own limits, and the other auth routes keep the
  general limit (ADR-005).
- A frontend that reads the session treats only "no session" and 401 as signed out. A refused or
  failed read (429, 5xx, an answer of another shape) is an error the page shows, never a
  signed-out view.

## Consequences

- Positive: page views no longer count against a client's auth budget, and session reads write
  nothing to the rate-limit table.
- Positive: an API failure can no longer show a signed-in user as signed out.
- Negative: a flood of `get-session` calls with forged cookies is not slowed by the auth limiter.
  It costs one signature check each and is left to the edge proxy, like any other unauthenticated
  traffic.

## Enforcement

- Integration test (`apps/api/src/access.int.test.ts`, "rate limiting"): 150 session reads from
  one address all succeed and leave no counter row.
- Unit tests (`packages/web-platform/src/session.test.ts`,
  `apps/web/src/features/access/session.test.ts`): a 429 or 5xx from `get-session` throws instead
  of reading as signed out.

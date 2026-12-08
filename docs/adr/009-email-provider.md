# ADR-009: Email provider

**Status:** Proposed
**Date:** 2026-12-08
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

Amends [ADR-005](005-accounts-and-sessions.md):

- the header's exception to [ADR-003](003-architecture-principles.md) section 6 "Background
  Work", and the section "Mail": invite and reset emails are still sent within the request after
  the real provider arrives, until [SMA-64](https://linear.app/smart-bet/issue/SMA-64) makes
  sending a claim → call → record job;
- "Consequences": a real mail transport now exists.

It records the email provider that [ADR-002](002-technology-stack.md) "Not Decided Here" leaves to
a new ADR, and changes no other tool choice. Where they disagree, this ADR wins.

## Context

Accounts ([ADR-005](005-accounts-and-sessions.md), "Mail") send invite and password-reset emails.
Until now the only transport printed mail to the console. [ADR-002](002-technology-stack.md),
"Not Decided Here", leaves the email provider to the issue that needs it. The provider must:

- accept a customer from Belarus and take a payment method the team can use;
- allow a sports-betting analytics product in its content policy;
- keep personal data where Belarusian law (99-З) allows it without a transfer permission;
- send account mail reliably to the large Russian-speaking mailbox providers.

## Options Considered

About 45 options were audited in
[SMA-64](https://linear.app/smart-bet/issue/SMA-64). The main outcomes:

- **Yandex Cloud Postbox:**
  - accepts Belarus tax residents, individuals included, paid in RUB by Belkart card;
  - data stays in Russia, which is on Belarus's adequate list;
  - has an SES-compatible API and SMTP;
  - 2,000 emails a month are free;
  - delivery events go only to Yandex Data Streams, with no webhooks.
- **Unisender Go** (ООО «Юнисендер», Minsk): has a Belarus offer and webhooks. Its policy rates
  betting as high-risk and requires payment by the legal entity that owns the sending domain. This
  is the fallback.
- **Rejected:**
  - global providers that refuse customers from Belarus or Russia (Amazon SES and others);
  - providers that ban gambling content (Resend, Postmark and others);
  - card-only EU providers, which carry a termination risk;
  - a business mailbox over SMTP, whose terms block template mail;
  - a self-hosted mail server, which unauthenticated delivery and IP reputation rule out.

## Decision

- **Yandex Cloud Postbox** sends account email in every environment.
- **We connect over SMTP** with STARTTLS required (or TLS on port 465), through nodemailer, behind
  the existing mail interface. SMTP is provider-neutral: moving to the fallback changes settings,
  not code.
- **Each environment has its own sender subdomain, Yandex Cloud folder, service account and API
  key**, so a dev key can never send as production. Each sender subdomain publishes SPF, DKIM
  (Postbox's managed keys) and DMARC.
- **Mail outside production carries a subject prefix** that marks its environment. Dev mail is
  not limited to an allowlist of recipients (owner decision, 2026-12-08). The dev stand holds demo
  data only, and invites come from its admins.
- **Until a legal entity exists, an individual pays for the account.** The contract moves to the
  legal entity before production carries real users.
- **Sending stays inside the request** after the provider arrives, which ADR-005 tied to the move
  to a background job. The two are delivered apart, so real mail does not wait for the job work.
  [SMA-64](https://linear.app/smart-bet/issue/SMA-64) ends this exception.

## Consequences

- Positive:
  - real mail reaches users from both environments;
  - the transport has no Postbox-specific code;
  - per-environment keys and subdomains keep dev and production reputations and credentials apart.
- Negative:
  - Postbox reports delivery, bounces and complaints only through Data Streams. Until we consume
    them, a failed send is all we learn.
  - The default quota is 200 emails a day, 1 a second. Support must raise it before an open beta.
  - Without an allowlist, a dev invite reaches whatever address an admin types.

## Enforcement

Tests run the SMTP transport against a local test server (`smtp-server`, a development
dependency), never the provider. The access config refuses the SMTP transport unless every SMTP
setting is present, and refuses the console transport in production (`platform/config` tests).
The SMTP transport fails a send whose connection cannot use TLS (`platform/mail` tests).

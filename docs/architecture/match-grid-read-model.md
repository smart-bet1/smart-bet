# Match Grid Read Model

How a row of the historical match grid is built from collected odds, and which record each cell
shows. The decisions behind it are [ADR-011](../adr/011-odds-collector-ingestion.md) and
[ADR-003](../adr/003-architecture-principles.md), sections "Data" and "Analytics Correctness";
this document describes how the code applies them. Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Data Flow

```mermaid
flowchart LR
  collector["odds-collector<br/>(own schemas)"] -->|read-only| importJob["import job<br/>(apps/worker)"]
  importJob -->|"maps names to our IDs,<br/>stamps availableAt"| canonical["canonical tables:<br/>championships, teams, fixtures,<br/>results, odds prices"]
  canonical -->|"query as of a moment"| grid["grid row"]
```

1. **odds-collector** fetches and stores fixtures, prices and results in its own schemas. This
   repository never writes there.
2. **The import** ([SMA-128](https://linear.app/smart-bet/issue/SMA-128)) reads the collector's
   tables read-only, validates them like a provider payload, maps championship and team names to
   our own IDs and writes our canonical tables. Every price and result keeps its source, the time
   the collector received it and the moment it became known (`availableAt`, ADR-011 "When a
   record counts as known"). Prices and results are appended, never updated.
3. **The grid query** reads only the canonical tables, never the collector's, and builds one row
   per fixture as of a moment `asOf`.

## What a Row Shows

- A row is a fixture with its championship, teams and kickoff. Fixtures, teams and championships
  are not filtered by `asOf`.
- Each odds column is one market, line and outcome. Its cell shows the price chosen as of `asOf`:
  among the fixture's prices for that column with `availableAt` before `asOf`, the latest
  `availableAt` wins; on a tie, the source order wins, then the latest receipt (ADR-011, "Which
  price a match shows"). The source order is defined once in the fixtures module's domain.
- Each column shows its chosen price, or null (never zero) when no price is known as of `asOf`.
- The result follows the same rule: it shows only once its `availableAt` is before `asOf`.
- The grid is not the backtest read: a backtest decided at kickoff also counts the fixture's own
  prices known exactly at kickoff (ADR-011, "Which price a match shows").
- Prices leave the database as exact decimal strings, as stored, never as floating-point numbers
  (ADR-003, "Data").

## Filters and Pages

- **Odds filter.** A value typed into an odds column matches the prices near it, as
  [GLOSSARY.md](../GLOSSARY.md), "Odds filter", defines. The window applies to the price the cell
  shows as of `asOf`, not to any price ever stored: a fixture whose earlier price was in the window
  but whose later one is not does not match. Several column filters must all match.
- **Twins search.** With `mode=twins`, the odds values select the exact twins on the chosen
  markets instead of the prices near each value ([GLOSSARY.md](../GLOSSARY.md), "Exact twins",
  "Single-market twins"). Each chosen market needs a value and no other column may have one. A
  twin's window is from the truncated value, included, to the next thousandth, excluded, so it
  runs on the same index and the same shown-price check as an odds filter; pages and the summary
  work as for any other search. Other features count twins through the `countTwins` of
  `createMatchGrid`, the same selection counted in the database.
- **Championship and team filters.** A team filter matches the team at home, away, or either.
- **Kickoff range.** From an instant, included, to an instant, not included, in UTC; a date
  means the start of that day in UTC.
- **Settled only.** The API (`GET /api/matches`) shows a fixture only once its result is known
  as of `asOf`, checked in the same statement that cuts the page, so a page is never short. A
  result is assumed to be a completed match: abandoned or cancelled matches are not distinguished
  yet.
- **Outcomes.** Each column's outcome is settled on the shown regular-time result as a win, a
  loss or void ([GLOSSARY.md](../GLOSSARY.md), "Settlement"), by the one settlement function in
  `packages/analytics`.
- **Pages.** Rows come newest kickoff first, then by fixture ID, and pages continue from a cursor
  holding the first page's `asOf` and the last row's kickoff and ID (ADR-003, "API
  Conventions"). A page also links back: `before`, holding its first row, reads the rows just
  newer than it, so the previous page shows the same rows in the same order. Every page is read
  as of the same moment; records imported later with an earlier `availableAt`
  ([ADR-011](../adr/011-odds-collector-ingestion.md)) can still appear. An `asOf` later than now
  is refused.
- **Summary.** `GET /api/matches/summary` takes the same filters without a cursor and reads every
  matching settled fixture, with no cap, in one statement, with the same visibility and choice
  rule as a page. Per odds column it gives flat-stake profit in stake units
  ([GLOSSARY.md](../GLOSSARY.md), "Profit"), the number of bets (a fixture without a price for the
  column is no bet) and the equity curve, oldest kickoff first. It also returns whether those
  bets, voids included, are below `SMALL_SAMPLE_THRESHOLD`; no screen shows it
  ([GLOSSARY.md](../GLOSSARY.md), "Small sample"). The arithmetic is one
  function in `packages/analytics`. Cost grows linearly with the matching fixtures: about 320 ms
  and 0.9 MB for 3 500 of them. A cap, aggregation in SQL or a downsampled curve is a later
  decision, taken when the volume grows.

## Why a Plain Query

The choice depends on `asOf`, so a view or a materialised view cannot hold the answer: a
materialised view would hold one moment only and need a refresh after every import. The grid is a
plain query that first finds the fixtures of the page, using an index on market, line, outcome and
price for an odds filter and the fixture indexes for the others, then picks the chosen price of
each column for those fixtures only. Revisit this when the query plan of a production-sized
volume says otherwise.

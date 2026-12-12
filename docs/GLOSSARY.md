# Glossary

Canonical terms for Smart Bet. Code, UI, docs and issues use these names. Russian terms in
parentheses are what users and competitors say. A metric formula defined here is the one the code
implements; changing it needs an ADR (`docs/adr/TEMPLATE.md`).

## Odds and Markets

- **Odds** — decimal odds unless stated otherwise. Fractional and American odds are display
  formats only.
- **Implied probability** — `1 / odds` for one outcome.
- **Margin / overround** (маржа) — `Σ(1 / odds) − 1` over all outcomes of a market.
- **Fair odds** — odds after removing the margin. The removal method (proportional by default) is
  named wherever fair odds are shown.
- **Market** — a bet type on a match: `1X2` (home / draw / away), `Total` (over/under N goals),
  `Asian handicap`, `Double chance`, `BTTS`.
- **Line** — the handicap or total value of a market, e.g. total 2.5.
- **Opening odds / closing odds** — the first odds offered and the last odds before kickoff.
  Closing odds are not available for a decision taken earlier. Where a price's time before kickoff
  is unknown, as in archived history, its latest pre-match price stands for the bet price
  ([ADR-011](adr/011-odds-collector-ingestion.md), "Which price a match shows").
- **Odds movement / line drop** (прогруз, падение коэффициента) — change of odds between two
  timestamps.
- **CLV (closing line value)** — `bet odds / closing odds − 1`.
- **Pre-match / live** — before kickoff / in-play.

## Method

- **Twins** (двойники) — past matches whose odds on chosen markets are within a tolerance of
  given odds, typed by the user or taken from another match; a past match is compared on its
  pre-match price, the one it shows as of the moment of the search
  ([ADR-011](adr/011-odds-collector-ingestion.md), "Which price a match shows").
- **Exact twins** (точные совпадения) — matches with a result known as of the moment of the
  search whose price on each chosen market equals the given odds to the thousandth: both are
  truncated to three decimals, the fourth dropped, not rounded, and compared exactly. 2.1004 and
  2.1005 are exact twins of 2.100, 2.101 is not, and 1.70 equals 1.7. The price compared is the
  one the match shows as of that moment
  ([ADR-011](adr/011-odds-collector-ingestion.md), "Which price a match shows"); a match without
  one on a chosen market is not a twin. The chosen markets are any set of the match grid's odds
  columns, 1X2 (home, draw and away) by default (product owner decision, 2026-12-10).
- **Single-market twins** (пробивка) — exact twins with one chosen market, e.g. Asian handicap 0
  at home; the match's other prices are not compared.
- **Odds corridor** (коэффициентный коридор) — a bucket of matches grouped by one or more odds
  ranges, e.g. home odds 2.10–2.19, or all three 1X2 odds truncated to tenths. In the match grid,
  each odds filter selects one such range for its column ("Odds filter").
- **Odds filter** (фильтр по коэффициенту) — a value typed into an odds column of the match grid.
  Its decimals, trailing zeros not counted, set how much of a price it fixes: a price matches when,
  cut to that many decimals (dropped, not rounded), it equals the value. So the window runs from
  the value, included, to one step of its last decimal more, excluded: `3`, `3.0` and `3.00` match
  3 up to 4, `3.1` and `3.10` match 3.1 up to 3.2, `3.15` matches 3.15 up to 3.16, and `3.157`
  matches 3.157 up to 3.158. A comma works as the decimal point. A click on an odds cell puts the
  price as the cell shows it, e.g. `2.10`, which then matches by the same rule (product owner
  decision, 2026-12-12).
- **Trend** (тренд) — outcome frequency or profit inside a corridor across a time window.
- **Edge** (плюсовая ставка, математическое преимущество) — historical outcome frequency higher
  than the fair implied probability; positive expected value.
- **Strategy** (система, фильтр) — a saved set of filters (leagues, markets, odds ranges, odds
  movement, time to kickoff) plus a staking rule.
- **Saved filter** (сохранённый фильтр) — a user's named set of match grid filters, kept without
  the page or the `asOf` moment, so it replays as of any moment: a strategy without a staking rule
  yet.
- **Filter** — one condition of a strategy.
- **Signal** — a fixture that currently matches a strategy.
- **Backtest** — replay of a strategy over historical matches using only data available at bet
  time.
- **Look-ahead bias** — using information unavailable at bet time in a filter or backtest.
- **Out-of-sample** — a period held out of strategy design and used only to test it.

## Staking and Results

- **Stake** — the amount bet.
- **Staking rule** — how a strategy sizes stakes: **flat** (флэт; the same stake on every bet) or
  **percentage of bank** (a fixed share of the current bank).
- **Settlement** — win, loss, void (stake returned; some bookmakers call it "push"), half-win,
  half-loss (Asian quarter lines). An Asian handicap 0 bet on a draw is void (product owner
  decision, 2026-12-10).
- **Profit** — sum of returns minus sum of stakes, over settled bets. At flat stakes it is often
  quoted in stake units (прибыль во флэтах).
- **ROI / yield** — `profit / total staked`. Smart Bet uses one metric, **ROI**, with this
  formula; "yield" is a synonym in UI copy only.
- **Hit rate** — winning bets / settled bets, voids excluded.
- **Equity curve** — cumulative profit over time, bet by bet.
- **Drawdown** — the largest peak-to-trough fall of cumulative profit.
- **Sample size** — the number of settled bets (for strategy and backtest results) or matches (for
  twins, corridor and trend frequencies) behind a rate; shown with every rate.
- **Small sample** — no rate is flagged, muted or hidden for the size of its sample; its sample
  size is shown and the user judges it (`docs/product/vision.md`, "Domain Principles").
- **Confidence interval** — the range a rate is likely to lie in given its sample size. Method and
  level are an open product question; until decided, nothing in the UI claims a confidence.
- **Bank / bankroll** (банк) — the money a user sets aside for betting.

## Data

- **Provider** — an external source of fixtures, results or odds (an API or feed we pay for or
  collect from).
- **Bookmaker** — a company offering odds; one provider may carry odds of many bookmakers.
- **Odds snapshot** — the odds of one market, from one bookmaker or averaged over several (then no
  bookmaker is named), for one fixture, as received at one moment. Snapshots are append-only.
- **Ingestion** — loading provider data into our database: fetch, validate, normalize, store.
- **Received at** — the moment the ingestion service stored a record; it sets "available at" for
  prices collected before kickoff, and is kept for audit.
- **Available at** — the moment a price or result became known: for a pre-match price, the earlier
  of its received-at time and the kickoff; for a result, the earlier of its received-at time and
  3 hours after kickoff (a result is known when received, and at the latest then). It decides what
  an `asOf` query sees ([ADR-011](adr/011-odds-collector-ingestion.md), "When a record counts as
  known").

## Product

- **Fixture** — a scheduled match. **Match** — a fixture with a result. Code uses `fixture` for
  both (the module is `fixtures`); "match" is fine in UI copy.
- **Plan** — a subscription tier (free and paid tiers; names and limits are an open product
  question).
- **Entitlement** — what a user may use now: features and limits, from their plan and their
  access-until date. Decided in one place (ADR-003, "Users, Access and Billing").
- **Access-until date** — when a user's access ends. An admin enters the last day with access
  (UTC); it is stored and returned as the exclusive instant, the next day at 00:00 UTC, and shown
  as that instant minus one day. Admins have none and never expire
  ([ADR-006](adr/006-access-expiry-and-entitlements.md#access-until-dates)).
- **Blocked account** — an account an admin has blocked: it gets no session until unblocked, and
  its access-until date is kept. A block is not an entitlement rule; admins cannot be blocked
  ([ADR-008](adr/008-blocked-accounts-and-last-sign-in.md#blocking)).
- **Alert** — a notification that a signal appeared.
- **Assistant** — the AI features: strategy building from text, explanations (including of a
  settled bet), backtest critique.

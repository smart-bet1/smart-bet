# Product Vision

Smart Bet (working name) is a web platform for statistical, odds-based betting analysis. It takes
the method that tools like Bet Baza teach through courses and coaching, and turns it into a
product: transparent data, a real backtester, saved strategies with alerts, and an AI assistant
that explains instead of selling hope.

Competitive context: [Competitor Landscape](competitor-landscape.md).

## Users

- **Primary:** Russian-speaking amateur and semi-professional football bettors who already bet
  pre-match and want an edge from data rather than tips.
- **Secondary:** experienced "odds analysts" who today use Bet Baza or spreadsheets and want
  faster tools, more markets and real backtests.

## Problem

Users need to tell whether a historical pattern is a repeatable signal or noise. That requires
knowing which odds were available at bet time, which matches qualified, and how much uncertainty
comes with the sample. In Bet Baza, users also face manual onboarding and a workflow taught
through courses. See the [Bet Baza profile](competitor-landscape.md#weaknesses-we-target).

## Value Proposition

1. **Understandable in minutes:** guided UI, inline hints and plain-language explanations replace
   the video course.
2. **Honest numbers:** every rate comes with its sample size; overfitting (the gap between in-sample
   and out-of-sample results) is flagged.
3. **Method as features:** odds "twins", odds corridors and trends computed automatically,
   with adjustable tolerances.
4. **Backtest before you bet:** visual strategy builder with ROI, hit rate, drawdown and equity
   curve, including out-of-sample checks.
5. **Act on time:** saved strategies produce a daily list of matching fixtures and alerts
   (Telegram first).
6. **AI assistant:** build a strategy from a sentence, explain a match or a strategy, critique a
   backtest, explain a settled bet against the data that was available before it. Grounded in
   our data only.

## Scope Phases

Phases are direction, not commitments; the Linear roadmap is the source of truth for timing.

- **MVP:** football, pre-match, 1X2 and totals; odds history from one or more bookmakers; match
  browser; twins and corridor analysis; simple filter-based strategies with backtest; accounts, a
  free tier and a demo on sample data.
- **Next:** Telegram alerts, AI strategy builder and explanations, odds movement (opening →
  closing, line drops), Asian handicaps, subscriptions.
- **Later:** more bookmakers and closing-line value, live mode, more sports, public verified
  strategy track records, community features.

## Domain Principles

These are binding for product and code; `AGENTS.md` repeats them for agents.

- **No look-ahead.** A backtest or filter uses only data available at the moment of the bet.
- **Show the math.** Every number can be traced to the matches behind it.
- **Sample size on every rate.** Every rate shows its sample size, and the user judges whether it
  is enough. No rate is flagged, muted or hidden because its sample is small.
- **AI never promises outcomes** and never states a statistic it did not get from a query.
- **Responsible gambling:** no "get rich" framing; staking and loss-limit guidance built in;
  age gating; links to help resources.

## Non-goals

- Being a bookmaker or taking bets.
- Selling tips from human tipsters.
- Guarantees of profit in any copy.

## Open Product Questions

- Sports-data and odds provider(s): coverage, history depth, licensing, cost.
- Target markets and the legal status of betting-analytics subscriptions there; payment
  processing options.
- Pricing and the free-tier boundary.
- Final product name.
- Confidence intervals: whether to show them, which method and level.

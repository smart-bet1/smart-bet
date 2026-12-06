# Competitor Landscape

Public product pages and documentation reviewed on 6 December 2026. The comparison covers
tools offered in Russian. The operating country of BetLab and Forepitch and availability by
country are unverified. The review used public information about paid and signed-in flows.

| Product | Match selection and odds | Historical testing | Alerts and AI |
|---|---|---|---|
| [Bet Baza](#bet-baza) | Historical and upcoming match grids with joint 1X2 odds corridors and exact twins. | Historical corridor sample and flat profit. The odds capture time is unverified. | Daily Telegram digest for saved filters. |
| [FHB STAT](https://fhbstat.com/articles/index/76) | Per-column odds ranges and saved filters across played and upcoming matches. | Win rate and profit for the filtered sample. The odds capture time used for this analysis is unverified. | Saved filters over upcoming matches. Automated alerts and AI are unverified. |
| [Statabet](https://statabet.ru/strategies) | Visual and text-based builder with odds, pre-match and live statistics, and match-minute filters. | ROI, win rate, equity curve and matching bets. The backtest's odds capture time is unverified. | AI fills the builder from text. The [product guide](https://statabet.ru/how-it-works) describes Telegram and push alerts. |
| [BetLab](https://betlab.club/training) | Football strategy builder with odds and in-play conditions such as score, minute and recent match events. | Retroanalysis of saved rules and profitability. The odds snapshot used to price historical signals is unverified. | Live scanning with signals in Telegram and the mobile app. AI strategy building is unverified. |
| [Forepitch](https://forepitch.com/ru/strategies/builder/) | Public football rules with league, outcome, odds range and model filters. | Uses average closing odds and reports match count, hit rate and uncertainty. Model filters use walk-forward forecasts, according to its methodology. | Premium offers saved rules, Telegram digests and push or Telegram alerts on a match. |

[FHB STAT's site](https://fhbstat.com/) lists a Russian business registration number.
[Statabet's site](https://statabet.ru/) lists its Russian media registration in the footer.

## What this means for Smart Bet

- **Pre-match odds search.** FHB STAT is the closest comparison for Bet Baza's odds-table
  workflow. Both let users filter a historical sample with several odds conditions at once.
- **Strategy workflow.** Statabet already documents the path from a natural-language rule to a
  historical report and alerts. BetLab is a reference for in-play scanning and notifications.
- **Data transparency.** Forepitch shows the pricing convention and uncertainty beside results.
  Smart Bet's [product principles](vision.md#domain-principles) require bet-time inputs and a
  trace from the reported metrics to the underlying matches. Compare equivalent timestamps and
  sources when evaluating backtests across products.

## Bet Baza

Bet Baza (bet-baza.com; the PRO and 3.0 apps run on bet-baza.pro) is a Russian "odds-analysis"
service running since June 2018. This profile records what is known as of 2026-12. Sources: the
public site, the closed VK group "Bet-baza.com - сервис Бет-База" and its articles, screenshots in posts and articles, and transcripts of the YouTube channel
"Миллионы с БетБазой". We have no product account, so nothing was verified inside the app. Items
marked *(unconfirmed)* are inferences.

### Product Line

| Product | Since | What it adds |
|---|---|---|
| **Бет-База** (later called **COM**) | 2018 | Historical match grid with per-column filters; the base for everything else |
| **PRO** (PRO 2.0 in Aug 2022) | by Feb 2021 | Daily line with per-match corridor statistics computed up front |
| **3.0 "Автопилот"** | 28 Aug 2024 | Team tags, first-half markets, saved filters with Telegram digests |
| **Хоккей** | 2025 (beta), reworked Apr 2026 | The same approach for ice hockey, with team tags |

Higher tiers are sold with the lower ones included (renewing 3.0 renews PRO and COM); there
is no standalone PRO price in the 2024–2026 posts. An "AI
autopilot" was announced in June 2023; what shipped as 3.0 has team tags, not an assistant.

### Data and UI

All tiers share one UI pattern: a DataTables-style grid, one row per match, one column per market,
a filter input under every column, pagination, and a "Сохранить фильтр" (save filter) button.
Cells of the outcomes that won are green.

- **Columns (COM):** weekday, championship, kickoff, final score, half-time score, teams, then
  odds for 1X2, Asian handicap 0 for each side, total under/over 2.5, BTTS yes, and the nine
  half-time/full-time results.
- **Tabs (COM):** База, Тотальная, Тренд, Рекомендации, Учебный материал (lessons), Калькулятор,
  Фильтр, Комбо фильтр.
- **PRO line:** the same odds plus, per upcoming match, the number of matches in its corridor,
  the corridor's flat profit for home, draw and away, double-chance odds, the bookmaker margin,
  and the number of exact twins (green counter). High profits are highlighted
  yellow (threshold not published).
- **3.0:** tabs База, PRO NEW, Фильтры, Фавориты; adds totals 3, BTTS no, first-half totals and
  first-half team totals; buttons showing the corridor and math-model counts ("K38", "M51"); a
  tag per team (below).
- **Volume:** about 23.6k matches in 2019, 57.4k in March 2021, over 100k during 2022.
- **Data source and bookmaker:** not disclosed. Users quote odds of Marathon and Fonbet
  *(unconfirmed which feeds the base)*. One set of odds per match; no odds history or timestamps
  are visible.

### The Method

Bet Baza teaches **odds analysis**: decide on a bet from bookmaker odds only, on the premise that
the odds already contain the bookmaker's model. Every tool below is a filter over the grid.

- **Odds corridor** (коридор): a joint bucket on all three 1X2 odds at once. Type each odd
  truncated to tenths into its column filter; the filter is a prefix match, so `3.` widens the corridor to a whole unit. Refine by championship,
  or by another market's odds.
- **Exact twins** (точные совпадения, двойники): matches with the same odds to the hundredth.
  "Пробивка" applies the same exact match to a single market, e.g. handicap 0.
- **Math model** (мат. модель): every market truncated to whole units at once, within one
  championship; a coarse fingerprint of the whole line. A team variant adds the team. Taught as
  stronger than the corridor for cup matches.
- **Profitability:** the sum of the odds of the matches where an outcome won, minus the number of
  matches: flat [profit](../GLOSSARY.md#staking-and-results) in stake units. Taught rule: consider
  an outcome showing at least 50% profitability, which in our terms is ROI ≥ 50% over the
  corridor's matches *(unconfirmed: the divisor is never stated)*. Sample size is said not to matter, and taught examples use 4–8 matches.
- **Corridor price** (цена коридора): the running flat profit of one outcome in a corridor, read
  like a price chart. The competitor claims a corridor has a "ceiling", after which the outcome
  should "bounce" the other way. No evidence is offered. Expecting a run of results to reverse is
  the gambler's fallacy (see the method critique in Sources); Smart Bet does not treat this signal
  as predictive. The neutral concept is a [trend](../GLOSSARY.md#method).
- **Margin** (маржа): the margin of the match's line, used as one more refining filter.
- **Team tags F / S / A** (3.0): favorite, mid-table, outsider. How they are computed is not
  published.
- **Reverse analysis** (реверс-анализ): after a bet loses, find which tool would have shown the
  actual outcome.
- **Daily routine** taught in posts: matches with exact twins first, then clear
  favorite-vs-outsider matches; skip "traps" (big-name matches, friendlies, line moves the
  analyst distrusts).

### Alerts

Saved filters show their matching fixtures on a Filters tab. Since autumn 2024 (3.0, then PRO) a
Telegram bot sends one digest a day with today's matches that fit a saved filter. No real-time alerts.

### Business Model

- Site tariffs (COM): 6,000 RUB / 7 days, 10,000 RUB / month, 16,000 RUB / 3 months, each
  "full access + training". No free trial.
- 3.0: 10,000 RUB / month at launch; 25,000 / 3 months, 44,000 / 6 months (Dec 2024).
- Frequent limited-slot promotions announced in VK: 20–60 "places", one to three days, payment
  by personal message. Examples: renewal 14,000 RUB / 6 months or 26,000 / year (Dec 2024);
  football tiers plus hockey for 5,000 RUB per month "instead of 13,000–16,000" (2025–2026);
  football 5,000, with hockey 6,000 (Nov 2026).
- Manual sales and access: the owner issues accounts by hand after payment.
- Coaching and community are part of the product: video courses, paid training cohorts, VIP
  forecasts, a closed Telegram chat, live streams. The YouTube channel has been inactive for about
  four years; VK engagement is low (single-digit likes per post in 2025–2026).

### Weaknesses We Target

The answers land in different phases; timing is in [vision.md](vision.md), "Scope Phases".

| Weakness | Smart Bet answer |
|---|---|
| No trial; access sold by personal message | Self-serve sign-up, a free tier and a demo on sample data |
| Needs video courses to read the grids | Guided UI, inline hints, AI explanations |
| Profitability judged on 4–8 matches; "sample size doesn't matter" | Sample size on every number; small samples flagged |
| "Corridor price" sold as predictive without evidence | Equity curves shown as history, with no reversal claims |
| No real backtest; no bet-time data | Backtests that use only data available at bet time |
| One undisclosed odds set, no timestamps or history | Timestamped odds snapshots, opening-to-closing movement |
| Tags and recommendations are opaque | Every signal and derived label traceable to its rule and matches |
| Reverse analysis: a hindsight search for the tool that would have worked | AI explains a settled bet against the data available before it |
| Only a once-a-day digest | An alert when a signal appears |
| No verifiable track record | Public, timestamped strategy records |
| Dated 2010s grid UI | Fast, responsive web app |

### Open Questions

Not answerable without an account:

- Data source and bookmaker; whether odds are opening, closing or captured at some other moment.
- How F/S/A tags and the "Рекомендации" tab are computed.
- What the Тотальная, Тренд, Калькулятор and Комбо фильтр tabs show in detail.
- Hockey markets and coverage.

### Sources

- <https://bet-baza.com/>, <https://bet-baza.com/about>
- VK group: <https://vk.com/betbaza> (closed; posts 2018–2026, pinned "golden fund" articles,
  match analyses such as <https://vk.com/@-170630371-vulverhempton-liverpul>)
- YouTube channel "Миллионы с БетБазой": "PRO: цена коридора, маржа"
  (<https://www.youtube.com/watch?v=fxhqWtVo96Q>), "Реверс-анализ четырех матчей"
  (<https://www.youtube.com/watch?v=R1n2K-gFUrc>), "КАК РАБОТАЕТ БЕТ БАЗА"
  (<https://www.youtube.com/watch?v=AHMnyl96V04>), "МЕТОДОЛОГИЯ"
  (<https://www.youtube.com/watch?v=bnKeN8Hgn7A>), "ФИЛЬТРЫ В БАЗЕ"
  (<https://www.youtube.com/watch?v=W6e6xioMYac>)
- User walkthrough (2024): <https://rutube.ru/video/2448e8004525b3ae0dba13abe16e5ecb/>
- Third-party reviews (possibly biased):
  <https://traders-rating.com/capper-rating/bet-baza-bet-baza-com-analiz-proekta-statistika-otzyvy-polzovatelej/>,
  <https://zbs.bet/rating/bet-baza/>
- Method critique: <https://fhbstat.com/articles/index/49>

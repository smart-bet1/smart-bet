import { describe, expect, it } from "vitest";
import { archiveDates } from "../domain/observation.ts";
import { readCalendar, readFixture } from "./primatips.ts";

const date = "2025-03-16";
const calendar = `<title>Football Tips for Mar 16, 2025 | PrimaTips.com</title>
  <div class="game-head">Teams</div>
  <a id="g_864869" href="/tip/karlsruher-ulm-1846-2-bundesliga-germany-864869" class="game">
    <span class="res rsl"><span class="r">0</span> <span class="sp">-</span> <span class="r">0</span></span>
  </a>`;
const fixturePage = `<h1 class="game-league">2. Bundesliga - <span>Germany</span></h1>
  <div class="game-time">Sunday, 16.03.2025<br/><span>12:30</span></div>
  <div class="team-flag-left"><h1>Karlsruher</h1></div>
  <div class="team-flag-right"><h1>Ulm 1846</h1></div>
  <td>12:30 (13:30&nbsp;local time)</td>
  <table class="odds">
    <tr><th class="odds-type" colspan="2">Both Teams to Score</th><th>BTS</th><th>OTS</th></tr>
    <tr><td class="bookmaker"><span class="dce">Coefficient</span></td><td class="odd">&nbsp;</td>
      <td class="odd up">1.80</td><td class="odd down">1.91</td></tr>
    <tr><td class="bookmaker">Probability</td><td>59%</td><td>41%</td></tr>
  </table>`;

describe("PrimaTips", () => {
  it("maps the published prices and full-time result with a UTC kickoff", () => {
    const [fixture] = readCalendar(calendar, date);
    if (!fixture) throw new Error("fixture expected");
    const actual = readFixture(fixturePage, date, fixture);
    expect(actual).toMatchObject({
      externalId: "864869",
      kickoffAt: new Date("2025-03-16T12:30:00Z"),
      score: { home: 0, away: 0 },
      quotes: [
        { market: "btts", line: "", selection: "yes", price: "1.80" },
        { market: "btts", line: "", selection: "no", price: "1.91" },
      ],
    });
    expect(readCalendar(calendar.replace("res rsl", "res live"), date)[0]?.score).toBeNull();
  });

  it("detects unparsed matches and accepts a calendar without pilot competitions", () => {
    expect(() => readCalendar(calendar.replace('class="game"', 'class="new-game"'), date)).toThrow(
      "Unparsed PrimaTips fixtures",
    );
    expect(() =>
      readCalendar(calendar.replace('class="game-head"', 'class="new-head"'), date),
    ).toThrow("calendar structure missing");
    expect(readCalendar(calendar.replace("2-bundesliga-germany", "another-league"), date)).toEqual(
      [],
    );
  });

  it("rejects a wrong calendar day, a switched fixture day and an impossible price", () => {
    expect(() => readCalendar(calendar, "2025-03-17")).toThrow("calendar date mismatch");
    const [fixture] = readCalendar(calendar, date);
    if (!fixture) throw new Error("fixture expected");
    expect(() =>
      readFixture(fixturePage.replace("16.03.2025", "17.03.2025"), date, fixture),
    ).toThrow("fixture date");
    expect(() => readFixture(fixturePage.replace("1.80", "0.99"), date, fixture)).toThrow();
  });
});

it("covers a rolling year even across leap day", () => {
  const dates = archiveDates("2024-02-29");
  expect(dates).toHaveLength(366);
  expect(dates[0]).toBe("2023-02-28");
  expect(dates.at(-1)).toBe("2024-02-28");
});

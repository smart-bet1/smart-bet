import { datePeriods, isDatePeriod } from "@smart-bet/contracts";
import { DateRangePicker, type DateRangePickerLabels, type DayRange } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { formatDate, formatKickoffInstant } from "../../i18n/format.ts";
import { calendarDate } from "../../lib/time-zone.ts";
import type { PeriodDays } from "./period.ts";
import { type BazaSearch, datesChoiceOf, withDates, withoutDates, withPeriod } from "./view.ts";

const NO_DAYS: DayRange = { from: "", to: "" };

/** A day `YYYY-MM-DD` as the user reads it; a value that is not a date, as typed in the URL. */
function dayText(day: string): string {
  // A day is a calendar date already in the user's zone: shown as is, not moved again.
  return calendarDate(day) === null
    ? day
    : formatDate(`${day}T00:00:00Z`, { locale: "ru", timeZone: "UTC" });
}

/**
 * The kickoff dates of База: one button with the chosen period or days, a calendar, the ready
 * periods and a reset. Each choice is sent at once, as a new search.
 */
export function DatesPicker({
  search,
  period,
  timeZone,
  error,
  change,
}: {
  search: BazaSearch;
  /** The days the search's period covers; null without a period. */
  period: PeriodDays | null;
  /** The user's IANA zone for exact kickoff instants. */
  timeZone: string;
  /** The API's refusal of the dates, if any. */
  error: string | undefined;
  /** Sends the search the choice makes of the current one. */
  change: (next: (current: BazaSearch) => BazaSearch) => void;
}) {
  const t = useTranslations("Baza.dates");
  const choice = datesChoiceOf(search);
  const formatInstant = (instant: string) =>
    formatKickoffInstant(instant, { locale: "ru", timeZone });
  const exactFrom = choice.kind === "range" ? formatInstant(choice.from) : null;
  const exactTo = choice.kind === "range" ? formatInstant(choice.to) : null;
  const exact = exactFrom !== null || exactTo !== null;
  const label = (() => {
    if (choice.kind === "all") return t("all");
    if (choice.kind === "period") return t(`chosen.${choice.period}`);
    const { from, to } = choice;
    const start = exactFrom ?? dayText(from);
    if (from === "")
      return exactTo === null
        ? t("toOnly", { to: dayText(to) })
        : t("toInstantOnly", { to: exactTo });
    if (to === "") return t("fromOnly", { from: start });
    return exactTo === null
      ? t("range", { from: start, to: dayText(to) })
      : t("rangeToInstant", { from: start, to: exactTo });
  })();
  // An exact bound cannot be selected as a day. Start the calendar empty so it never rounds a
  // bound or sorts a day against an instant. Applying new days deliberately replaces the range.
  const value: DayRange =
    choice.kind === "range" && !exact ? { from: choice.from, to: choice.to } : (period ?? NO_DAYS);
  const labels = useMemo(
    (): DateRangePickerLabels => ({
      dialog: t("dialog"),
      clear: t("clear"),
      periods: t("periods"),
      from: t("from"),
      to: t("to"),
      notChosen: t("notChosen"),
      clearFrom: t("clearFrom"),
      clearTo: t("clearTo"),
      reset: t("reset"),
      apply: t(exact ? "replace" : "apply"),
    }),
    [t, exact],
  );
  const presets = useMemo(() => datePeriods.map((id) => ({ id, label: t(`presets.${id}`) })), [t]);
  return (
    <DateRangePicker
      name={t("name")}
      label={label}
      value={value}
      presets={presets}
      activePreset={choice.kind === "period" ? choice.period : undefined}
      hasExternalRange={exact}
      formatDay={dayText}
      locale="ru"
      error={error}
      labels={labels}
      onApply={(days) => change((current) => withDates(current, days))}
      onPreset={(id) => {
        if (isDatePeriod(id)) change((current) => withPeriod(current, id));
      }}
      onClear={() => change(withoutDates)}
    />
  );
}

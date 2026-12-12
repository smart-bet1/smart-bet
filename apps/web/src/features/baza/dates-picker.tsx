"use client";

import { datePeriods, isDatePeriod } from "@smart-bet/contracts";
import { DateRangePicker, type DateRangePickerLabels, type DayRange } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { formatDate } from "../../i18n/format.ts";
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
  error,
  change,
}: {
  search: BazaSearch;
  /** The days the search's period covers; null without a period. */
  period: PeriodDays | null;
  /** The API's refusal of the dates, if any. */
  error: string | undefined;
  /** Sends the search the choice makes of the current one. */
  change: (next: (current: BazaSearch) => BazaSearch) => void;
}) {
  const t = useTranslations("Baza.dates");
  const choice = datesChoiceOf(search);
  const label = (() => {
    switch (choice.kind) {
      case "all":
        return t("all");
      case "period":
        return t(`chosen.${choice.period}`);
      case "range": {
        const { from, to } = choice;
        if (from !== "" && to !== "") return t("range", { from: dayText(from), to: dayText(to) });
        return from !== ""
          ? t("fromOnly", { from: dayText(from) })
          : t("toOnly", { to: dayText(to) });
      }
    }
  })();
  const value: DayRange =
    choice.kind === "range" ? { from: choice.from, to: choice.to } : (period ?? NO_DAYS);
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
      apply: t("apply"),
    }),
    [t],
  );
  const presets = useMemo(() => datePeriods.map((id) => ({ id, label: t(`presets.${id}`) })), [t]);
  return (
    <DateRangePicker
      name={t("name")}
      label={label}
      value={value}
      presets={presets}
      activePreset={choice.kind === "period" ? choice.period : undefined}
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

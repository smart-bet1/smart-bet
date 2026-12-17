"use client";

import { CalendarIcon, XIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ru } from "react-day-picker/locale";
import {
  applyOf,
  type DayRange,
  dayOf,
  firstEndOf,
  followedDraft,
  localDateOf,
  pickDay,
  type RangeEnd,
} from "../date-range/selection.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "./button.tsx";
import { Calendar } from "./calendar.tsx";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "./popover.tsx";

export type { DayRange } from "../date-range/selection.ts";

const LOCALES = { ru } as const;

export type DateRangePickerLabels = {
  /** Accessible name of the picker's dialog. */
  dialog: string;
  /** The × on the button, which removes the dates without opening the picker. */
  clear: string;
  /** Accessible name of the ready periods. */
  periods: string;
  from: string;
  to: string;
  /** Shown for an end not chosen. */
  notChosen: string;
  clearFrom: string;
  clearTo: string;
  reset: string;
  apply: string;
};

export type DateRangePickerProps = {
  /** The button's accessible name, before the choice it shows, e.g. "Даты матчей". */
  name: string;
  /** What the button shows: the period's name, the range or the text for no dates. */
  label: string;
  /** The days applied now, "" for an open end; a period's days while one is chosen. */
  value: DayRange;
  presets: readonly { id: string; label: string }[];
  /** The preset applied now, if any: shown pressed. */
  activePreset?: string | undefined;
  /** The caller has an active filter that cannot be represented as calendar days. */
  hasExternalRange?: boolean;
  /** A day `YYYY-MM-DD` as the user reads it, e.g. "01.03.2025". */
  formatDay: (day: string) => string;
  locale: keyof typeof LOCALES;
  /** The caller's reason for refusing the dates, shown under the button. */
  error?: string | undefined;
  labels: DateRangePickerLabels;
  onApply: (range: DayRange) => void;
  onPreset: (id: string) => void;
  onClear: () => void;
};

const NO_DAYS: DayRange = { from: "", to: "" };

/** Shown for a range in the calendar: an end alone is shown as a one-day range. */
function selectedOf(range: DayRange) {
  const from = localDateOf(range.from);
  const to = localDateOf(range.to);
  if (from !== null) return { from, to: to ?? undefined };
  return to === null ? undefined : { from: to, to };
}

/**
 * One button for a date range: it shows the choice and opens a calendar with ready periods. Days
 * picked in the calendar apply with "apply"; a period or a reset applies at once.
 */
export function DateRangePicker({
  name,
  label,
  value,
  presets,
  activePreset,
  hasExternalRange = false,
  formatDay,
  locale,
  error,
  labels,
  onApply,
  onPreset,
  onClear,
}: DateRangePickerProps) {
  const errorId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  // The value the open picker started from. If it moves while the picker is open (e.g. a period's
  // days once the page learns the user's zone), an untouched draft follows it.
  const [base, setBase] = useState(value);
  if (base.from !== value.from || base.to !== value.to) {
    setBase(value);
    setDraft(followedDraft(draft, base, value));
  }
  const [end, setEnd] = useState<RangeEnd>("from");
  // Set on each opening; the calendar renders only while the picker is open.
  const [month, setMonth] = useState(() => new Date());
  const chosen =
    hasExternalRange || value.from !== "" || value.to !== "" || activePreset !== undefined;

  const openChange = (next: boolean) => {
    if (next) {
      setDraft(value);
      setEnd(firstEndOf(value));
      setMonth(localDateOf(value.from) ?? localDateOf(value.to) ?? new Date());
    }
    setOpen(next);
  };
  const apply = () => {
    setOpen(false);
    const outcome = applyOf(draft, value);
    if (outcome === "clear") onClear();
    else if (outcome === "apply") onApply(draft);
  };
  const endButton = (which: RangeEnd) => {
    const day = draft[which];
    return (
      <div className="flex min-w-0 items-center gap-0.5">
        <Button
          variant={end === which ? "secondary" : "ghost"}
          size="sm"
          aria-pressed={end === which}
          onClick={() => setEnd(which)}
          className="min-w-0"
        >
          <span className="truncate">
            {labels[which]}: {day === "" ? labels.notChosen : formatDay(day)}
          </span>
        </Button>
        {day !== "" && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={which === "from" ? labels.clearFrom : labels.clearTo}
            onClick={() => {
              setDraft({ ...draft, [which]: "" });
              setEnd(which);
            }}
            className="px-1.5"
          >
            <XIcon aria-hidden="true" className="size-3.5" />
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-1">
      <Popover open={open} onOpenChange={openChange}>
        <PopoverAnchor asChild>
          <div className="flex w-fit max-w-full items-center rounded-md border border-input bg-background">
            <PopoverTrigger asChild>
              <Button
                ref={trigger}
                variant="ghost"
                aria-label={`${name}: ${label}`}
                aria-invalid={error === undefined ? undefined : true}
                aria-describedby={error === undefined ? undefined : errorId}
                className={cn(
                  "min-w-0 rounded-r-none font-normal",
                  hasExternalRange && "h-auto min-h-8 shrink py-1 text-start",
                )}
              >
                <CalendarIcon aria-hidden="true" className="size-4 text-muted-foreground" />
                <span className={hasExternalRange ? "min-w-0 whitespace-normal" : "truncate"}>
                  {label}
                </span>
              </Button>
            </PopoverTrigger>
            {chosen && (
              <Button
                variant="ghost"
                aria-label={labels.clear}
                onClick={() => {
                  onClear();
                  // The × goes away with the dates; the focus stays on the picker's button.
                  trigger.current?.focus();
                }}
                className="rounded-l-none px-2"
              >
                <XIcon aria-hidden="true" className="size-4" />
              </Button>
            )}
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          collisionPadding={8}
          aria-label={labels.dialog}
          // The calendar takes the focus itself, on the chosen day or today. On a short screen the
          // picker scrolls within the room left beside the button, so none of it is out of reach.
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="flex max-h-(--radix-popover-content-available-height) w-auto max-w-[calc(100vw-1rem)] flex-col gap-3 overflow-y-auto p-3 sm:flex-row"
        >
          <fieldset
            aria-label={labels.periods}
            className="m-0 flex min-w-0 flex-wrap gap-1 border-0 p-0 sm:w-32 sm:flex-col sm:flex-nowrap"
          >
            {presets.map((preset) => (
              <Button
                key={preset.id}
                variant={preset.id === activePreset ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={preset.id === activePreset}
                onClick={() => {
                  setOpen(false);
                  onPreset(preset.id);
                }}
                className="sm:justify-start"
              >
                {preset.label}
              </Button>
            ))}
          </fieldset>
          <div className="flex flex-col gap-2">
            <Calendar
              mode="range"
              autoFocus
              locale={LOCALES[locale]}
              month={month}
              onMonthChange={setMonth}
              selected={selectedOf(draft)}
              onSelect={(_range, day) => {
                const picked = pickDay(draft, end, dayOf(day));
                setDraft(picked.range);
                setEnd(picked.next);
              }}
              className="p-0 [--cell-size:--spacing(10)] sm:[--cell-size:--spacing(8)]"
            />
            <div className="flex flex-col gap-0.5">
              {endButton("from")}
              {endButton("to")}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setOpen(false);
                  setDraft(NO_DAYS);
                  if (chosen) onClear();
                }}
              >
                {labels.reset}
              </Button>
              <Button size="sm" onClick={apply}>
                {labels.apply}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
      {error !== undefined && (
        <span id={errorId} className="text-negative text-xs leading-tight">
          {error}
        </span>
      )}
    </div>
  );
}

"use client";

import { TriangleAlert } from "lucide-react";
import { type Dispatch, type MouseEvent, type SetStateAction, useId, useState } from "react";
import { cn } from "../lib/utils.ts";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip.tsx";

export type SmallSampleFlagProps = {
  /** Accessible name of the flag, e.g. "Малая выборка". */
  label: string;
  /** Why the value is unreliable; shown on hover, focus and tap, always announced. */
  hint: string;
  className?: string | undefined;
};

/**
 * A tap opens the hint: Radix tooltips open only on hover and keyboard focus, and close on click,
 * so the default is prevented. The trigger's pointerdown already closes an open hint, so a click
 * always opens rather than toggles. A tap elsewhere, Escape or blur closes it.
 * Exported for the unit test; the repo has no DOM test environment yet.
 */
export function openOnClick(
  event: Pick<MouseEvent, "preventDefault">,
  setOpen: Dispatch<SetStateAction<boolean>>,
): void {
  event.preventDefault();
  setOpen(true);
}

/**
 * The warning icon of a small sample. It is a focusable button so keyboard and touch users reach
 * the hint; the hint is also an always-present description, so screen readers get it without the
 * tooltip.
 */
export function SmallSampleFlag({ label, hint, className }: SmallSampleFlagProps) {
  const hintId = useId();
  const [open, setOpen] = useState(false);
  return (
    <TooltipProvider>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            aria-describedby={hintId}
            data-slot="small-sample-flag"
            onClick={(event) => openOnClick(event, setOpen)}
            className={cn(
              "inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-warning-icon outline-none focus-visible:ring-2 focus-visible:ring-ring",
              className,
            )}
          >
            <TriangleAlert aria-hidden="true" className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent>{hint}</TooltipContent>
      </Tooltip>
      <span id={hintId} className="sr-only">
        {hint}
      </span>
    </TooltipProvider>
  );
}

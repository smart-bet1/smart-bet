"use client";

import { TriangleAlert } from "lucide-react";
import { useId } from "react";
import { cn } from "../lib/utils.ts";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip.tsx";

export type SmallSampleFlagProps = {
  /** Accessible name of the flag, e.g. "Малая выборка". */
  label: string;
  /** Why the value is unreliable; shown on hover and focus, always announced as a description. */
  hint: string;
  className?: string;
};

/**
 * The warning icon of a small sample. It is a focusable button so keyboard users reach the hint;
 * the hint is also an always-present description, so screen readers get it without the tooltip.
 */
export function SmallSampleFlag({ label, hint, className }: SmallSampleFlagProps) {
  const hintId = useId();
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            aria-describedby={hintId}
            data-slot="small-sample-flag"
            className={cn(
              "inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-warning-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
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

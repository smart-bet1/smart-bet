"use client";

import { useSyncExternalStore } from "react";
import {
  chooseDensity,
  DENSITIES,
  type Density,
  readDensity,
  subscribeToDensity,
} from "../data-grid/density.ts";
import { cn } from "../lib/utils.ts";
import { buttonVariants } from "./button.tsx";

export type DensityToggleProps = {
  /** Accessible name of the control group. */
  label: string;
  /** Visible text of each option. */
  optionLabels: Readonly<Record<Density, string>>;
  className?: string;
};

/** Sets the data-grid density for this device; every grid without a density prop follows it. */
export function DensityToggle({ label, optionLabels, className }: DensityToggleProps) {
  // The server cannot know the stored density; no option is pressed until hydration.
  const current = useSyncExternalStore(subscribeToDensity, readDensity, () => null);
  return (
    <fieldset
      aria-label={label}
      className={cn("inline-flex rounded-md border border-input bg-background p-0.5", className)}
    >
      {DENSITIES.map((density) => (
        <button
          key={density}
          type="button"
          aria-pressed={current === density}
          onClick={() => chooseDensity(density)}
          className={cn(
            buttonVariants({ variant: current === density ? "default" : "ghost", size: "sm" }),
            "rounded-sm text-sm",
            current !== density && "text-muted-foreground",
          )}
        >
          {optionLabels[density]}
        </button>
      ))}
    </fieldset>
  );
}

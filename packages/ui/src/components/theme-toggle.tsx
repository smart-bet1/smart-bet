"use client";

import { useSyncExternalStore } from "react";
import { cn } from "../lib/utils.ts";
import {
  chooseTheme,
  readThemePreference,
  subscribeToTheme,
  THEME_PREFERENCES,
  type ThemePreference,
} from "../theme/theme.ts";
import { buttonVariants } from "./button.tsx";

export type ThemeToggleProps = {
  /** Accessible name of the control group. */
  label: string;
  /** Visible text of each option. */
  optionLabels: Readonly<Record<ThemePreference, string>>;
  className?: string;
};

export function ThemeToggle({ label, optionLabels, className }: ThemeToggleProps) {
  // The server cannot know the stored preference; no option is pressed until hydration.
  const current = useSyncExternalStore(subscribeToTheme, readThemePreference, () => null);
  return (
    <fieldset
      aria-label={label}
      className={cn("inline-flex rounded-md border border-input bg-background p-0.5", className)}
    >
      {THEME_PREFERENCES.map((preference) => (
        <button
          key={preference}
          type="button"
          aria-pressed={current === preference}
          onClick={() => chooseTheme(preference)}
          className={cn(
            buttonVariants({ variant: current === preference ? "default" : "ghost", size: "sm" }),
            "rounded-sm text-sm",
            current !== preference && "text-muted-foreground",
          )}
        >
          {optionLabels[preference]}
        </button>
      ))}
    </fieldset>
  );
}

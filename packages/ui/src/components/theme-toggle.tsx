"use client";

import { useSyncExternalStore } from "react";
import { cn } from "../lib/utils.ts";
import {
  applyStoredTheme,
  readThemePreference,
  THEME_PREFERENCES,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "../theme/theme.ts";

const CHANGE_EVENT = "smart-bet-theme-change";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function choose(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Without storage the choice still applies until the page reloads.
  }
  applyStoredTheme(THEME_STORAGE_KEY);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export type ThemeToggleProps = {
  /** Accessible name of the control group. */
  label: string;
  /** Visible text of each option. */
  optionLabels: Readonly<Record<ThemePreference, string>>;
  className?: string;
};

export function ThemeToggle({ label, optionLabels, className }: ThemeToggleProps) {
  // The server cannot know the stored preference; no option is pressed until hydration.
  const current = useSyncExternalStore(subscribe, readThemePreference, () => null);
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
          onClick={() => choose(preference)}
          className={cn(
            "h-7 rounded-sm px-2.5 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            current === preference
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
          )}
        >
          {optionLabels[preference]}
        </button>
      ))}
    </fieldset>
  );
}

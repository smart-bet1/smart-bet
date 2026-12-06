// Theme preference lives in localStorage, per device. An inline script in <head> applies it before
// first paint, so a dark-theme user never sees a light flash; the toggle reuses the same function.

export const THEME_STORAGE_KEY = "smart-bet-theme";
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export function readThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return THEME_PREFERENCES.find((preference) => preference === stored) ?? "system";
  } catch {
    return "system";
  }
}

/**
 * Sets the `dark` class on <html> from the stored preference. Self-contained (only its argument
 * and browser globals), because its source text is also inlined as the pre-paint script.
 */
export function applyStoredTheme(storageKey: string): void {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(storageKey);
  } catch {
    // Storage can be blocked (privacy mode); fall back to the system theme.
  }
  const dark =
    stored === "dark" ||
    (stored !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

/** Inline it in <head>: applies the theme now and follows system changes and other tabs. */
export const themeInitScript = `(function(apply,key){apply(key);window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",function(){apply(key)});window.addEventListener("storage",function(e){if(e.key===key)apply(key)})})(${applyStoredTheme.toString()},${JSON.stringify(THEME_STORAGE_KEY)})`;

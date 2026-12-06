// Theme preference lives in localStorage, per device. An inline script in <head> applies it before
// first paint, so a dark-theme user never sees a light flash; the toggle then applies each choice.

const THEME_STORAGE_KEY = "smart-bet-theme";
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";
const CHANGE_EVENT = "smart-bet-theme-change";

/**
 * Inline it in <head>: applies the stored theme now, then follows system changes and other tabs.
 * Plain ES5 written by hand, so what runs in the browser is exactly what theme.test.ts runs.
 */
export const themeInitScript = `(function () {
  var key = ${JSON.stringify(THEME_STORAGE_KEY)};
  var media = window.matchMedia(${JSON.stringify(SYSTEM_DARK_QUERY)});
  function stored() {
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }
  function apply(preference) {
    var dark = preference === "dark" || (preference !== "light" && media.matches);
    document.documentElement.classList.toggle("dark", dark);
  }
  apply(stored());
  media.addEventListener("change", function () {
    apply(stored());
  });
  window.addEventListener("storage", function (event) {
    if (event.key === key) apply(event.newValue);
  });
})();`;

function parsePreference(value: string | null): ThemePreference {
  return THEME_PREFERENCES.find((preference) => preference === value) ?? "system";
}

// The last choice made on this page. It outlives a blocked localStorage (privacy mode), so the
// toggle still shows and applies the choice until the page reloads.
let chosen: ThemePreference | null = null;

export function readThemePreference(): ThemePreference {
  if (chosen) return chosen;
  try {
    return parsePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

/** Same rule as the init script's apply(); keep the two in step. */
function applyTheme(preference: ThemePreference): void {
  const dark =
    preference === "dark" ||
    (preference === "system" && window.matchMedia(SYSTEM_DARK_QUERY).matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function chooseTheme(preference: ThemePreference): void {
  chosen = preference;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage is blocked: the in-memory choice above still applies.
  }
  applyTheme(preference);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function subscribeToTheme(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY) return;
    // Another tab chose; its value wins over this page's last choice.
    chosen = null;
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

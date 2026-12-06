// Theme preference lives in localStorage, per device. An inline script in <head> applies it before
// first paint, so a dark-theme user never sees a light flash; the toggle then applies each choice.

const THEME_STORAGE_KEY = "smart-bet-theme";
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";
const CHANGE_EVENT = "smart-bet-theme-change";

// A choice made on this page is also kept on <html> (data-theme-preference). When localStorage is
// blocked (privacy mode), that is the one place both the init script and the toggle read it from.

/**
 * Inline it in <head>: applies the stored theme now, then follows system changes and other tabs.
 * Plain ES5 written by hand, so what runs in the browser is exactly what theme.test.ts runs.
 */
export const themeInitScript = `(function () {
  var key = ${JSON.stringify(THEME_STORAGE_KEY)};
  var media = window.matchMedia(${JSON.stringify(SYSTEM_DARK_QUERY)});
  var root = document.documentElement;
  function valid(value) {
    return value === "light" || value === "dark" || value === "system" ? value : null;
  }
  function stored() {
    var value = null;
    try {
      value = valid(window.localStorage.getItem(key));
    } catch (e) {}
    return value || valid(root.dataset.themePreference);
  }
  function apply(preference) {
    var dark = preference === "dark" || (preference !== "light" && media.matches);
    root.classList.toggle("dark", dark);
  }
  apply(stored());
  media.addEventListener("change", function () {
    apply(stored());
  });
  window.addEventListener("storage", function (event) {
    if (event.key === key) apply(event.newValue);
  });
})();`;

function parsePreference(value: string | null | undefined): ThemePreference | undefined {
  return THEME_PREFERENCES.find((preference) => preference === value);
}

/** Same lookup as the init script's stored(): localStorage, then this page's last choice. */
export function readThemePreference(): ThemePreference {
  let stored: ThemePreference | undefined;
  try {
    stored = parsePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    // Storage is blocked; fall through to the choice kept on <html>.
  }
  return stored ?? parsePreference(document.documentElement.dataset.themePreference) ?? "system";
}

/** Same rule as the init script's apply(); theme.test.ts proves the two agree. */
function applyTheme(preference: ThemePreference): void {
  const dark =
    preference === "dark" ||
    (preference === "system" && window.matchMedia(SYSTEM_DARK_QUERY).matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function chooseTheme(preference: ThemePreference): void {
  document.documentElement.dataset.themePreference = preference;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage is blocked: the choice kept on <html> still applies until the page reloads.
  }
  applyTheme(preference);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function subscribeToTheme(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

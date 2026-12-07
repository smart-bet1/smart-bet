// Grid density is a per-device preference in localStorage, like the theme. An inline script in
// <head> copies it to <html data-grid-density> before first paint; the grid's sizes are CSS
// variables keyed on that attribute (globals.css), so a stored density never flashes the default.

const DENSITY_STORAGE_KEY = "smart-bet-grid-density";
export const DENSITIES = ["compact", "comfortable"] as const;
export type Density = (typeof DENSITIES)[number];
/** Dense by default: the grid exists to show many matches at once. */
export const DEFAULT_DENSITY: Density = "compact";

const CHANGE_EVENT = "smart-bet-grid-density-change";

/**
 * Inline it in <head>: applies the stored density now, then follows other tabs.
 * Plain ES5 written by hand, so what runs in the browser is exactly what density.test.ts runs.
 */
export const densityInitScript = `(function () {
  var key = ${JSON.stringify(DENSITY_STORAGE_KEY)};
  var root = document.documentElement;
  function apply() {
    var value = null;
    try {
      value = window.localStorage.getItem(key);
    } catch (e) {}
    root.dataset.gridDensity =
      value === "compact" || value === "comfortable" ? value : ${JSON.stringify(DEFAULT_DENSITY)};
  }
  apply();
  window.addEventListener("storage", function (event) {
    if (event.key === key) apply();
  });
})();`;

function parseDensity(value: string | null | undefined): Density | undefined {
  return DENSITIES.find((density) => density === value);
}

/**
 * The density on <html>: set by the init script from storage, then by each choice. It is also
 * the only record of a choice when localStorage is blocked.
 */
export function readDensity(): Density {
  return parseDensity(document.documentElement.dataset.gridDensity) ?? DEFAULT_DENSITY;
}

function applyDensity(density: Density): void {
  document.documentElement.dataset.gridDensity = density;
}

/** Same rule as the init script's apply(): the stored density, or the default. */
function applyStoredDensity(): void {
  let stored: Density | undefined;
  try {
    stored = parseDensity(window.localStorage.getItem(DENSITY_STORAGE_KEY));
  } catch {
    // Storage is blocked: fall back to the default, like the init script.
  }
  applyDensity(stored ?? DEFAULT_DENSITY);
}

export function chooseDensity(density: Density): void {
  applyDensity(density);
  try {
    window.localStorage.setItem(DENSITY_STORAGE_KEY, density);
  } catch {
    // Storage is blocked: the attribute still holds the choice until the page reloads.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Calls onChange when this page or another tab changes the density. */
export function subscribeToDensity(onChange: () => void): () => void {
  // Applies another tab's write itself rather than rely on the init script having run first;
  // applying the same value twice is harmless.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== DENSITY_STORAGE_KEY) return;
    applyStoredDensity();
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

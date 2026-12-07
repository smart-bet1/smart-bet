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
    if (value === "compact" || value === "comfortable") root.dataset.gridDensity = value;
  }
  apply();
  window.addEventListener("storage", function (event) {
    if (event.key === key) apply();
  });
})();`;

// The choice made on this page. When localStorage is blocked it is the only record of the
// choice; otherwise it matches storage until another tab writes, which clears it.
let pageChoice: Density | undefined;

function parseDensity(value: string | null | undefined): Density | undefined {
  return DENSITIES.find((density) => density === value);
}

/** This page's choice, then localStorage, then what the init script applied, then the default. */
export function readDensity(): Density {
  if (pageChoice !== undefined) return pageChoice;
  let stored: Density | undefined;
  try {
    stored = parseDensity(window.localStorage.getItem(DENSITY_STORAGE_KEY));
  } catch {
    // Storage is blocked; fall through to the attribute on <html>.
  }
  return stored ?? parseDensity(document.documentElement.dataset.gridDensity) ?? DEFAULT_DENSITY;
}

export function chooseDensity(density: Density): void {
  pageChoice = density;
  document.documentElement.dataset.gridDensity = density;
  try {
    window.localStorage.setItem(DENSITY_STORAGE_KEY, density);
  } catch {
    // Storage is blocked: the page choice above still applies until the page reloads.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Calls onChange when this page or another tab changes the density. */
export function subscribeToDensity(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== DENSITY_STORAGE_KEY) return;
    pageChoice = undefined;
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

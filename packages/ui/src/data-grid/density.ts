// Grid density is a per-device preference in localStorage, like the theme. When storage is
// blocked (privacy mode), the choice still holds for this page until it reloads.

const DENSITY_STORAGE_KEY = "smart-bet-grid-density";
export const DENSITIES = ["compact", "comfortable"] as const;
export type Density = (typeof DENSITIES)[number];
/** Dense by default: the grid exists to show many matches at once. */
export const DEFAULT_DENSITY: Density = "compact";

const CHANGE_EVENT = "smart-bet-grid-density-change";

let pageChoice: Density | undefined;

function parseDensity(value: string | null | undefined): Density | undefined {
  return DENSITIES.find((density) => density === value);
}

/** localStorage first, then this page's last choice, then the default. */
export function readDensity(): Density {
  let stored: Density | undefined;
  try {
    stored = parseDensity(window.localStorage.getItem(DENSITY_STORAGE_KEY));
  } catch {
    // Storage is blocked; fall through to the choice made on this page.
  }
  return stored ?? pageChoice ?? DEFAULT_DENSITY;
}

export function chooseDensity(density: Density): void {
  pageChoice = density;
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
    if (event.key === DENSITY_STORAGE_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

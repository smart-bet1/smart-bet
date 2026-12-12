import { z } from "zod";

// Feature flags (docs/adr/004-platform-code-and-flag-delivery.md, "Feature flags end to end").
// A flag with no value set is off. Delete the entry when its feature is fully launched; the
// compiler then points at every remaining use.
export type FlagDefinition = {
  /** The web app may read this flag through GET /flags. */
  readonly webVisible: boolean;
  /** The Linear issue whose work removes the flag. */
  readonly removeWith: `https://linear.app/smart-bet/issue/SMA-${number}`;
};

export type FlagList = Readonly<Record<string, FlagDefinition>>;

export const flags = {
  /** Invite-only accounts: sign-in, invites, password reset, access expiry and their routes. */
  accounts: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-19" },
  /** Operational metrics on the admin home. */
  betaOverview: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-159" },
  /** The worker's hourly import of collected fixtures, results and odds (ADR-011). */
  importCollectedOdds: {
    webVisible: false,
    removeWith: "https://linear.app/smart-bet/issue/SMA-134",
  },
  /** Read canonical sports data from the collector's PostgreSQL contract (ADR-011). */
  collectorReadContract: {
    webVisible: false,
    removeWith: "https://linear.app/smart-bet/issue/SMA-146",
  },
  /** The historical match grid, GET /api/matches, over the imported data (ADR-011, "Delivery"). */
  matchGrid: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-134" },
  /** Saved filters of the match grid, /api/saved-filters, saving them in База and "Мои фильтры". */
  savedFilters: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-134" },
} as const satisfies FlagList;

export type FlagName = keyof typeof flags & string;

export type WebFlagName = {
  [N in FlagName]: (typeof flags)[N]["webVisible"] extends true ? N : never;
}[FlagName];

/** `newBacktestEngine` → `FLAG_NEW_BACKTEST_ENGINE`. */
export const flagEnvName = (name: string): string =>
  `FLAG_${name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase()}`;

/** Response of GET /flags: the web-visible flags and their values. */
export const webFlagsSchema = z.record(z.string(), z.boolean());
export type WebFlags = z.infer<typeof webFlagsSchema>;

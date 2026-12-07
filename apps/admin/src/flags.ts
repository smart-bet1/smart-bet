import type { WebFlagName } from "@smart-bet/contracts";
import { createFlagReader, type FlagReader, hideUnlessOn } from "@smart-bet/web-platform/server";
import { adminConfig } from "./config.ts";

// Admin reads the flags visible to web, from the API's GET /flags, like web
// (docs/adr/007-admin-app.md, "Shape"). A page behind a flag calls requireFlag after
// requireAdmin().

let reader: FlagReader | undefined;

const adminFlagReader = (): FlagReader => {
  reader ??= createFlagReader({ apiUrl: adminConfig().apiUrl });
  return reader;
};

/** Renders "not found" unless the flag is on. */
export function requireFlag(name: WebFlagName): Promise<void> {
  return hideUnlessOn(adminFlagReader(), name);
}

/** Whether a flag is on, for a part of a page; false when the API cannot say. */
export function isFlagOn(name: WebFlagName): Promise<boolean> {
  return adminFlagReader().isOn(name);
}

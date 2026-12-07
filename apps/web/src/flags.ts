import type { WebFlagName } from "@smart-bet/contracts";
import { createFlagReader, type FlagReader, hideUnlessOn } from "@smart-bet/web-platform/server";
import { webConfig } from "./config.ts";

// Web's flag reader, built once from its own config (see packages/web-platform/src/flags.ts).

let reader: FlagReader | undefined;

const webFlagReader = (): FlagReader => {
  reader ??= createFlagReader({ apiUrl: webConfig().apiUrl });
  return reader;
};

/** Call at the top of a page or layout that sits behind a flag. */
export function requireWebFlag(name: WebFlagName): Promise<void> {
  return hideUnlessOn(webFlagReader(), name);
}

/** Whether a flag is on, for a part of a page; false when the API cannot say. */
export function isWebFlagOn(name: WebFlagName): Promise<boolean> {
  return webFlagReader().isOn(name);
}

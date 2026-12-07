import type { ReactNode } from "react";
import { requireWebFlag } from "../../flags.ts";

// Every account screen is hidden while the accounts flag is off.
export default async function AccessLayout({ children }: { children: ReactNode }) {
  await requireWebFlag("accounts");
  return children;
}

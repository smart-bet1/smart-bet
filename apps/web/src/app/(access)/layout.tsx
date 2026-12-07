import { connection } from "next/server";
import type { ReactNode } from "react";
import { requireWebFlag } from "../../flags.ts";

// Every account screen is hidden while the accounts flag is off. The flag is read per request,
// never at build time, so the pages are rendered dynamically.
export default async function AccessLayout({ children }: { children: ReactNode }) {
  await connection();
  await requireWebFlag("accounts");
  return children;
}

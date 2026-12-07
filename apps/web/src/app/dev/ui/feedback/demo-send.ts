"use server";

import { webConfig } from "../../../../config.ts";
import type { SendResult } from "../../../../features/feedback/send.ts";

// A stand-in for the feedback action on /dev/ui/feedback?send=demo: it accepts any draft after a
// pause, so the dialog's success path can be tried, and closed mid-send, without an API.

const PAUSE_MS = 1_500;

export async function demoSend(_draft: unknown): Promise<SendResult> {
  // Server actions stay callable in production builds; this one does nothing there.
  if (!webConfig().isDevelopment) return { ok: false, error: "unexpected" };
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  return { ok: true };
}

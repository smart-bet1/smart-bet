"use client";

import { useEffect } from "react";
import { postAuth } from "./client.ts";

/**
 * Ends the session of a user the admin check refused. It runs in the browser: a page render
 * cannot change cookies, and only the browser's own request carries the admin origin that
 * Better Auth trusts for a sign-out.
 */
export function EndSession() {
  useEffect(() => {
    void postAuth("sign-out");
  }, []);
  return null;
}

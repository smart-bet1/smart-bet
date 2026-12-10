"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { TIME_ZONE_COOKIE } from "./time-zone.ts";

const YEAR_S = 365 * 24 * 3600;

const cookieValue = (): string | undefined =>
  document.cookie
    .split("; ")
    .find((pair) => pair.startsWith(`${TIME_ZONE_COOKIE}=`))
    ?.slice(TIME_ZONE_COOKIE.length + 1);

/**
 * Tells the server the browser's time zone: a server-rendered page cannot ask the browser, so the
 * zone travels in a cookie, and a page rendered without it (or with another) is refreshed once.
 * It refreshes only after writing a new value, so it cannot loop, even if the server refuses it.
 */
export function TimeZoneCookie() {
  const router = useRouter();
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone === undefined || zone === "" || cookieValue() === zone) return;
    const secure = window.location.protocol === "https:" ? "; secure" : "";
    // biome-ignore lint/suspicious/noDocumentCookie: cookieStore needs a secure context and a recent browser; the value is an IANA name from Intl, with no characters to escape.
    document.cookie = `${TIME_ZONE_COOKIE}=${zone}; path=/; max-age=${YEAR_S}; samesite=lax${secure}`;
    // Cookies may be off: then the page stays in UTC, labelled, rather than refreshing in vain.
    if (cookieValue() === zone) router.refresh();
  }, [router]);
  return null;
}

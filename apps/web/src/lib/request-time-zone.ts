import { cookies } from "next/headers";
import { FALLBACK_TIME_ZONE, TIME_ZONE_COOKIE, validTimeZone } from "./time-zone.ts";

/**
 * The zone of this request's browser, from the cookie TimeZoneCookie sets; UTC until it has, or
 * when the cookie holds anything Intl does not know.
 */
export async function requestTimeZone(): Promise<string> {
  return validTimeZone((await cookies()).get(TIME_ZONE_COOKIE)?.value) ?? FALLBACK_TIME_ZONE;
}

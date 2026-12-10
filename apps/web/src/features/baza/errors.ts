import { errorKeyByCode } from "@smart-bet/web-platform";

// Maps an answer of GET /api/matches to a message key under "Baza.errors" in messages/ru.json.
// Status 0 means no answer arrived (a network error or a timeout).

export type BazaErrorKey = "signedOut" | "forbidden" | "unavailable" | "unexpected";

// The API answers no codes of its own here; a 404 without one is the matchGrid flag turned off
// after the page checked it, which the shared mapping reports as unavailable. Access that ended
// is caught before the call by requireActiveAccount; one ending in between reads as forbidden.
export const bazaErrorKey: (status: number, body: unknown) => BazaErrorKey =
  errorKeyByCode<BazaErrorKey>({});

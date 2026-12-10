import { API_ERROR_CODES, type SaveFilterErrorCode } from "@smart-bet/contracts";
import { errorKeyByCode } from "@smart-bet/web-platform";

// Maps an answer of GET /api/matches to a message key under "Baza.errors" in messages/ru.json.
// Status 0 means no answer arrived (a network error or a timeout).

export type BazaErrorKey = "signedOut" | "forbidden" | "unavailable" | "unexpected";

// The API answers no codes of its own here; a 404 without one is the matchGrid flag turned off
// after the page checked it, which the shared mapping reports as unavailable. Access that ended
// is caught before the call by requireActiveAccount; one ending in between reads as forbidden.
export const bazaErrorKey: (status: number, body: unknown) => BazaErrorKey =
  errorKeyByCode<BazaErrorKey>({});

/** Message keys under "Baza.save.errors" for an answer of POST /api/saved-filters. */
export type SaveFilterErrorKey = BazaErrorKey | "invalid" | "limit";

const saveFilterKeys: Readonly<Record<SaveFilterErrorCode, SaveFilterErrorKey>> = {
  [API_ERROR_CODES.BAD_REQUEST]: "invalid",
  [API_ERROR_CODES.SAVED_FILTER_LIMIT]: "limit",
};

// A 404 without a code is the savedFilters or matchGrid flag turned off after the page checked.
export const saveFilterErrorKey: (status: number, body: unknown) => SaveFilterErrorKey =
  errorKeyByCode(saveFilterKeys);

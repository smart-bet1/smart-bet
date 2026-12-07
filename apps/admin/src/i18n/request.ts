import { getRequestConfig } from "next-intl/server";
import messages from "../../messages/ru.json" with { type: "json" };
import { defaultLocale } from "./locale.ts";

// Single locale, no i18n routing: every request gets the ru catalogue. A second locale would
// pick it here (cookie or header) and load its own catalogue.
export default getRequestConfig(async () => ({
  locale: defaultLocale,
  messages,
}));

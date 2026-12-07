import type messages from "../messages/ru.json";
import type { AppLocale } from "./i18n/locale.ts";

declare module "next-intl" {
  interface AppConfig {
    Locale: AppLocale;
    Messages: typeof messages;
  }
}

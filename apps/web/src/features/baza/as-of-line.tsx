import { useTranslations } from "next-intl";
import { formatDateTime } from "../../i18n/format.ts";

/** The "Данные на …" line: the moment База's rows and rates were read as of, in the user's zone. */
export function AsOfLine({ asOf, timeZone }: { asOf: string; timeZone: string }) {
  const t = useTranslations("Baza");
  return (
    <p className="text-muted-foreground text-sm">
      <time dateTime={asOf}>
        {t("asOf", { dateTime: formatDateTime(asOf, { locale: "ru", timeZone }) })}
      </time>
    </p>
  );
}

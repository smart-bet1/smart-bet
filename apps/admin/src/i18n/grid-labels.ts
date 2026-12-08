import type { DataGridLabels } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

/** The data grid's labels from the catalogue, with the screen's own text for no rows. Stable. */
export function useGridLabels(empty: string): DataGridLabels {
  const t = useTranslations("DataGrid");
  return useMemo(
    () => ({
      selectAll: t("selectAll"),
      dateFrom: t("dateFrom"),
      dateTo: t("dateTo"),
      invalidOddsPrefix: t("invalidOddsPrefix"),
      empty,
      pagination: t("pagination"),
      firstPage: t("firstPage"),
      previousPage: t("previousPage"),
      nextPage: t("nextPage"),
      lastPage: t("lastPage"),
    }),
    [t, empty],
  );
}

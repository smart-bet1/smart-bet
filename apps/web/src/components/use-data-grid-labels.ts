"use client";

import type { DataGridLabels } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

/** The DataGrid's own strings from the "DataGrid" catalogue namespace; stable across renders. */
export function useDataGridLabels(): DataGridLabels {
  const t = useTranslations("DataGrid");
  return useMemo(
    () => ({
      selectAll: t("selectAll"),
      dateFrom: t("dateFrom"),
      dateTo: t("dateTo"),
      invalidOddsPrefix: t("invalidOddsPrefix"),
      empty: t("empty"),
      pagination: t("pagination"),
      firstPage: t("firstPage"),
      previousPage: t("previousPage"),
      nextPage: t("nextPage"),
      lastPage: t("lastPage"),
    }),
    [t],
  );
}

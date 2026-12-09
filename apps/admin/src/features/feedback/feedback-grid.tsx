"use client";

import type { FeedbackReport } from "@smart-bet/contracts";
import { DataGrid, type DataGridColumn } from "@smart-bet/ui";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { formatInstant } from "../../i18n/format.ts";
import { useGridLabels } from "../../i18n/grid-labels.ts";
import { FeedbackStatusBadge } from "./feedback-status-badge.tsx";
import { authorOf, categoryOf, excerptOf } from "./view.ts";

function useColumns(): readonly DataGridColumn<FeedbackReport>[] {
  const t = useTranslations("Feedback");
  return useMemo(() => {
    const author = (report: FeedbackReport) => {
      const found = authorOf(report);
      return found.kind === "account" ? found.name : t("report.authorGone", { id: found.name });
    };
    return [
      {
        id: "createdAt",
        header: t("columns.createdAt"),
        value: (report) => formatInstant(report.createdAt),
        width: 170,
      },
      {
        id: "status",
        header: t("columns.status"),
        value: (report) => t(`statuses.${report.status}`),
        render: (report) => <FeedbackStatusBadge status={report.status} />,
        width: 130,
      },
      {
        id: "category",
        header: t("columns.category"),
        value: (report) => t(`categories.${categoryOf(report)}`),
        width: 120,
      },
      {
        id: "text",
        header: t("columns.text"),
        value: (report) => excerptOf(report.text),
        render: (report) => (
          <span className="flex flex-col gap-1">
            <Link href={`/feedback/${report.id}`} className="underline underline-offset-4">
              {excerptOf(report.text)}
            </Link>
            {report.context.truncated && (
              <span className="text-muted-foreground text-xs">{t("truncated")}</span>
            )}
          </span>
        ),
        width: 520,
      },
      { id: "author", header: t("columns.author"), value: author, width: 240 },
      {
        id: "page",
        header: t("columns.page"),
        value: (report) => report.context.url,
        width: 280,
      },
    ];
  }, [t]);
}

const reportKey = (report: FeedbackReport) => report.id;

export function FeedbackGrid({ reports }: { reports: readonly FeedbackReport[] }) {
  const t = useTranslations("Feedback");
  const columns = useColumns();
  const labels = useGridLabels(t("list.empty"));
  return (
    <DataGrid
      label={t("gridLabel")}
      columns={columns}
      rows={reports}
      getRowId={reportKey}
      labels={labels}
    />
  );
}

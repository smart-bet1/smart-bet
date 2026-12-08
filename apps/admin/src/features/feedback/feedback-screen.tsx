"use client";

import {
  type FeedbackReport,
  feedbackCategoryFilters,
  feedbackStatuses,
} from "@smart-bet/contracts";
import {
  Badge,
  Button,
  DataGrid,
  type DataGridColumn,
  Label,
  NativeSelect,
  NativeSelectOption,
} from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { formatInstant } from "../../i18n/format.ts";
import { useGridLabels } from "../../i18n/grid-labels.ts";
import type { FeedbackSearch } from "./api.ts";
import { authorOf, categoryOf, excerptOf, isCategoryFilter, isFeedbackStatus } from "./view.ts";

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
        render: (report) => (
          <Badge variant={report.status === "new" ? "secondary" : "outline"}>
            {t(`statuses.${report.status}`)}
          </Badge>
        ),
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

/** Filters as a plain GET form: the result is a URL that can be reloaded and linked to. */
function Filters({ search }: { search: FeedbackSearch }) {
  const t = useTranslations("Feedback");
  return (
    <form
      method="get"
      action="/feedback"
      aria-label={t("filters.label")}
      className="flex flex-wrap items-end gap-3 rounded-lg border border-border p-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="feedback-status">{t("filters.status")}</Label>
        <NativeSelect
          id="feedback-status"
          name="status"
          defaultValue={isFeedbackStatus(search.status) ? search.status : ""}
        >
          <NativeSelectOption value="">{t("filters.anyStatus")}</NativeSelectOption>
          {feedbackStatuses.map((status) => (
            <NativeSelectOption key={status} value={status}>
              {t(`statuses.${status}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="feedback-category">{t("filters.category")}</Label>
        <NativeSelect
          id="feedback-category"
          name="category"
          defaultValue={isCategoryFilter(search.category) ? search.category : ""}
        >
          <NativeSelectOption value="">{t("filters.anyCategory")}</NativeSelectOption>
          {feedbackCategoryFilters.map((category) => (
            <NativeSelectOption key={category} value={category}>
              {t(`categories.${category}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <Button type="submit">{t("filters.submit")}</Button>
      <Link href="/feedback" className={buttonVariants({ variant: "outline" })}>
        {t("filters.reset")}
      </Link>
    </form>
  );
}

const reportKey = (report: FeedbackReport) => report.id;

/** The inbox below its title: the filters and one page of reports, newest first. */
export function FeedbackScreen({
  reports,
  search,
}: {
  reports: readonly FeedbackReport[] | null;
  search: FeedbackSearch;
}) {
  const t = useTranslations("Feedback");
  const columns = useColumns();
  const labels = useGridLabels(t("list.empty"));
  return (
    <div className="flex flex-col gap-4">
      <Filters search={search} />
      {reports && (
        <DataGrid
          label={t("gridLabel")}
          columns={columns}
          rows={reports}
          getRowId={reportKey}
          labels={labels}
        />
      )}
    </div>
  );
}

import {
  type FeedbackReport,
  feedbackCategoryFilters,
  feedbackStatuses,
} from "@smart-bet/contracts";
import { Button, Label, NativeSelect, NativeSelectOption } from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { FeedbackSearch } from "./api.ts";
import { FeedbackGrid } from "./feedback-grid.tsx";
import { isCategoryFilter, isFeedbackStatus } from "./view.ts";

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

export function FeedbackScreen({
  reports,
  search,
}: {
  reports: readonly FeedbackReport[] | null;
  search: FeedbackSearch;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Filters search={search} />
      {reports && <FeedbackGrid reports={reports} />}
    </div>
  );
}

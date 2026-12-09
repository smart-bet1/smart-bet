import { type FeedbackReport, feedbackThemes } from "@smart-bet/contracts";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { formatInstant } from "../../i18n/format.ts";
import { StatusControl } from "./status-control.tsx";
import { authorOf, categoryOf, filtersText, pageLinkOf } from "./view.ts";

/** A theme the catalogue names; null for any other stored value, which is shown as it is. */
const themeOf = (theme: string) => feedbackThemes.find((known) => known === theme) ?? null;

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[12rem_1fr] gap-3">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** One report: its text, the context to rebuild the tester's view, its author and status. */
export function FeedbackReportView({ report }: { report: FeedbackReport }) {
  const t = useTranslations("Feedback");
  const { context } = report;
  const theme = themeOf(context.theme);
  const author = authorOf(report);
  const link = pageLinkOf(report);
  return (
    <div className="flex flex-col gap-6">
      <StatusControl id={report.id} status={report.status} />
      {context.truncated && (
        <p className="rounded-md border border-border p-3 text-negative text-sm">
          {t("report.truncated")}
        </p>
      )}
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t("report.text")}</h2>
        <p className="whitespace-pre-wrap break-words">{report.text}</p>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t("report.context")}</h2>
        <dl className="flex flex-col gap-2 text-sm">
          <Row term={t("report.category")}>{t(`categories.${categoryOf(report)}`)}</Row>
          <Row term={t("report.author")}>
            {author.kind === "account" ? author.name : t("report.authorGone", { id: author.name })}
          </Row>
          <Row term={t("report.createdAt")}>{formatInstant(report.createdAt)}</Row>
          <Row term={t("report.clientTime")}>
            {formatInstant(context.clientTime, { seconds: true })}
          </Row>
          <Row term={t("report.page")}>
            <span className="flex flex-col gap-1">
              <code className="break-all">{context.url}</code>
              {link ? (
                <a
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-fit underline underline-offset-4"
                >
                  {t("report.openPage")}
                </a>
              ) : (
                <span className="text-muted-foreground">{t("report.noLink")}</span>
              )}
            </span>
          </Row>
          <Row term={t("report.filters")}>
            <pre className="overflow-x-auto rounded-md border border-border p-2 text-xs">
              {filtersText(report)}
            </pre>
          </Row>
          <Row term={t("report.theme")}>{theme ? t(`report.themes.${theme}`) : context.theme}</Row>
          <Row term={t("report.appVersion")}>
            <code>{context.appVersion}</code>
          </Row>
        </dl>
      </section>
    </div>
  );
}

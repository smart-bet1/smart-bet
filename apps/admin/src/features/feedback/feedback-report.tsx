"use client";

import { type FeedbackReport, type FeedbackStatus, feedbackThemes } from "@smart-bet/contracts";
import { Badge, Button, FormMessage } from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, useState, useTransition } from "react";
import { formatInstant } from "../../i18n/format.ts";
import { changeFeedbackStatus } from "./actions.ts";
import type { StatusResult } from "./api.ts";
import {
  authorOf,
  categoryOf,
  filtersText,
  nextStatuses,
  pageLinkOf,
  refreshesAfter,
} from "./view.ts";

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

/** The status and the buttons that move the report to each other status. */
function StatusControl({ report }: { report: FeedbackReport }) {
  const t = useTranslations("Feedback");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<StatusResult | null>(null);

  const move = (status: FeedbackStatus) =>
    startTransition(async () => {
      const answer = await changeFeedbackStatus(report.id, report.status, status).catch(
        (): StatusResult => ({ ok: false, error: "unavailable" }),
      );
      setResult(answer);
      // The report comes from the server: render the page again to show the change.
      if (refreshesAfter(answer)) router.refresh();
    });

  return (
    <section aria-label={t("report.status")} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground text-sm">{t("report.status")}</span>
        <Badge variant={report.status === "new" ? "secondary" : "outline"}>
          {t(`statuses.${report.status}`)}
        </Badge>
        {nextStatuses(report.status).map((status) => (
          <Button
            key={status}
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => move(status)}
          >
            {t("report.moveTo", { status: t(`statuses.${status}`) })}
          </Button>
        ))}
      </div>
      {/* Stays mounted and is filled, so screen readers announce each result. */}
      <div className="min-h-5">
        {result?.ok === false ? (
          <FormMessage tone="error">{t(`errors.${result.error}`)}</FormMessage>
        ) : (
          <FormMessage tone="info">
            {result?.ok ? t("report.changed", { status: t(`statuses.${result.status}`) }) : ""}
          </FormMessage>
        )}
      </div>
    </section>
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
      <StatusControl report={report} />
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

import type { DataHealth, DataJobStatus } from "@smart-bet/contracts";
import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { formatInstant } from "../../i18n/format.ts";
import { type Duration, durationOf, issuesText, type JobHealth, jobHealthOf } from "./view.ts";

const healthBadge: Record<JobHealth, { variant: "secondary" | "outline"; className?: string }> = {
  ok: { variant: "secondary" },
  failing: {
    variant: "outline",
    className: "border-transparent bg-destructive text-destructive-foreground",
  },
  neverRan: { variant: "outline" },
  notRegistered: { variant: "outline" },
};

function useDuration() {
  const t = useTranslations("DataHealth");
  return (duration: Duration) => t(`duration.${duration.unit}`, { value: duration.value });
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function StaleBanner({ freshness }: { freshness: DataHealth["freshness"] }) {
  const t = useTranslations("DataHealth");
  const formatDuration = useDuration();
  const limit = formatDuration(durationOf(freshness.staleAfterSeconds * 1000));
  return (
    <div role="alert" className="rounded-md bg-warning p-4 text-sm text-warning-foreground">
      <p className="font-semibold">{t("stale.title")}</p>
      <p>
        {freshness.newestImportAt
          ? t("stale.since", { at: formatInstant(freshness.newestImportAt), limit })
          : t("stale.never", { limit })}
      </p>
    </div>
  );
}

function JobRow({ job }: { job: DataJobStatus }) {
  const t = useTranslations("DataHealth");
  const formatDuration = useDuration();
  const health = jobHealthOf(job);
  const badge = healthBadge[health];
  const ran = (run: { at: string; durationMs: number | null }) =>
    run.durationMs === null
      ? formatInstant(run.at)
      : t("jobs.ranFor", {
          at: formatInstant(run.at),
          duration: formatDuration(durationOf(run.durationMs)),
        });
  return (
    <TableRow>
      <TableCell>
        <code>{job.name}</code>
      </TableCell>
      <TableCell>
        <Badge variant={badge.variant} className={badge.className}>
          {t(`jobs.health.${health}`)}
        </Badge>
      </TableCell>
      <TableCell>{job.lastSuccess ? ran(job.lastSuccess) : t("jobs.none")}</TableCell>
      <TableCell>
        {job.lastFailure ? (
          <span className="flex flex-col gap-1">
            <span>{ran(job.lastFailure)}</span>
            <span className="break-words text-negative">
              {job.lastFailure.error || t("jobs.noError")}
            </span>
          </span>
        ) : (
          t("jobs.none")
        )}
      </TableCell>
      <TableCell>{job.nextRunAt ? formatInstant(job.nextRunAt) : t("jobs.unscheduled")}</TableCell>
    </TableRow>
  );
}

function RefusalRow({ refusal }: { refusal: DataHealth["imports"]["latestRefusals"][number] }) {
  const t = useTranslations("DataHealth");
  const issues = issuesText(refusal.issues);
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">{formatInstant(refusal.at)}</TableCell>
      <TableCell>
        <code>{refusal.captureId}</code>
      </TableCell>
      <TableCell className="break-words">{refusal.reason}</TableCell>
      <TableCell>{t(refusal.retryable ? "refusals.yes" : "refusals.no")}</TableCell>
      <TableCell>
        {issues ? (
          <pre className="max-h-48 max-w-xl overflow-auto rounded-md border border-border p-2 text-xs">
            {issues}
          </pre>
        ) : (
          t("refusals.noIssues")
        )}
      </TableCell>
    </TableRow>
  );
}

function Count({ label, total, today }: { label: string; total: number; today?: number }) {
  const t = useTranslations("DataHealth");
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border p-4">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="font-semibold text-2xl tabular-nums">
        {t("counts.number", { value: total })}
      </dd>
      {today !== undefined && (
        <dd className="text-muted-foreground text-sm">{t("counts.today", { value: today })}</dd>
      )}
    </div>
  );
}

/** The data health report: stale warning, data jobs, table counts and the import log. */
export function DataHealthScreen({ report }: { report: DataHealth }) {
  const t = useTranslations("DataHealth");
  const { counts, imports, freshness } = report;
  return (
    <div className="flex flex-col gap-6">
      {freshness.stale && <StaleBanner freshness={freshness} />}
      <p className="text-muted-foreground text-sm">
        {t("asOf", {
          asOf: formatInstant(report.asOf),
          todayFrom: formatInstant(report.todayFrom),
          newest: freshness.newestImportAt ? formatInstant(freshness.newestImportAt) : t("never"),
        })}
      </p>

      <Section title={t("jobs.title")}>
        {report.jobs.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("jobs.empty")}</p>
        ) : (
          <Table aria-label={t("jobs.title")}>
            <TableHeader>
              <TableRow>
                <TableHead>{t("jobs.name")}</TableHead>
                <TableHead>{t("jobs.state")}</TableHead>
                <TableHead>{t("jobs.lastSuccess")}</TableHead>
                <TableHead>{t("jobs.lastFailure")}</TableHead>
                <TableHead>{t("jobs.nextRun")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.jobs.map((job) => (
                <JobRow key={job.name} job={job} />
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section title={t("counts.title")}>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Count
            label={t("counts.fixtures")}
            total={counts.fixtures}
            today={counts.fixturesToday}
          />
          <Count label={t("counts.prices")} total={counts.prices} />
          <Count label={t("counts.results")} total={counts.results} today={counts.resultsToday} />
        </dl>
      </Section>

      <Section title={t("imports.title")}>
        <Table aria-label={t("imports.title")} className="max-w-xl">
          <TableHeader>
            <TableRow>
              <TableHead>{t("imports.outcome")}</TableHead>
              <TableHead className="text-right">{t("imports.today")}</TableHead>
              <TableHead className="text-right">{t("imports.total")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(["imported", "rejected"] as const).map((outcome) => (
              <TableRow key={outcome}>
                <TableCell>{t(`imports.outcomes.${outcome}`)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {t("counts.number", { value: imports.today[outcome] })}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {t("counts.number", { value: imports.total[outcome] })}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>

      <Section title={t("refusals.title")}>
        {imports.latestRefusals.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("refusals.empty")}</p>
        ) : (
          <Table aria-label={t("refusals.title")}>
            <TableHeader>
              <TableRow>
                <TableHead>{t("refusals.at")}</TableHead>
                <TableHead>{t("refusals.capture")}</TableHead>
                <TableHead>{t("refusals.reason")}</TableHead>
                <TableHead>{t("refusals.retryable")}</TableHead>
                <TableHead>{t("refusals.issues")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {imports.latestRefusals.map((refusal) => (
                <RefusalRow key={refusal.captureId} refusal={refusal} />
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
    </div>
  );
}

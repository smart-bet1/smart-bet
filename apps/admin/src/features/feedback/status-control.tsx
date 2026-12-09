"use client";

import type { FeedbackStatus } from "@smart-bet/contracts";
import { Button, FormMessage } from "@smart-bet/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { changeFeedbackStatus } from "./actions.ts";
import type { StatusResult } from "./api.ts";
import { FeedbackStatusBadge } from "./feedback-status-badge.tsx";
import { nextStatuses, refreshesAfter } from "./view.ts";

/** The status and the buttons that move the report to each other status. */
export function StatusControl({ id, status }: { id: string; status: FeedbackStatus }) {
  const t = useTranslations("Feedback");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<StatusResult | null>(null);

  const move = (next: FeedbackStatus) =>
    startTransition(async () => {
      const answer = await changeFeedbackStatus(id, status, next).catch(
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
        <FeedbackStatusBadge status={status} />
        {nextStatuses(status).map((status) => (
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

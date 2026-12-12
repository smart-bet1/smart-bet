import type { BetaOverview } from "@smart-bet/contracts";
import { Badge } from "@smart-bet/ui";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { formatInstant } from "../../i18n/format.ts";

const counts = ["signedIn", "pendingInvites", "newFeedback", "appliedFilters"] as const;
type LinkedMetric = "freshness" | Exclude<(typeof counts)[number], "appliedFilters">;

export function BetaOverviewCards({
  overview,
  links,
}: {
  overview: BetaOverview;
  links: Record<LinkedMetric, string>;
}) {
  const t = useTranslations("BetaOverview");
  const freshness = overview.freshness.status === "available" ? overview.freshness.value : null;
  const newestImportAt = freshness?.newestImportAt;
  const missingImport = freshness ? t("neverImported") : t("unavailable");
  const values = [
    {
      metric: "freshness" as const,
      text: newestImportAt ? formatInstant(newestImportAt) : missingImport,
    },
    ...counts.map((metric) => {
      const source = overview[metric];
      return {
        metric,
        text:
          source.status === "available" ? t("number", { value: source.value }) : t("unavailable"),
      };
    }),
  ];
  return (
    <section aria-labelledby="beta-overview-heading" className="flex flex-col gap-3">
      <h2 id="beta-overview-heading" className="font-semibold">
        {t("title")}
      </h2>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {values.map(({ metric, text }) => (
          <div key={metric} className="flex flex-col gap-1 rounded-lg border border-border p-4">
            <dt className="text-sm">
              {metric === "appliedFilters" ? (
                t(metric)
              ) : (
                <Link href={links[metric]} className="underline underline-offset-4">
                  {t(metric)}
                </Link>
              )}
            </dt>
            <dd className="font-semibold tabular-nums">{text}</dd>
            {metric === "appliedFilters" && (
              <dd className="text-muted-foreground text-sm">{t("appliedFiltersSinceRollout")}</dd>
            )}
            {metric === "freshness" && freshness?.stale && (
              <dd>
                <Badge
                  variant="outline"
                  className="border-transparent bg-warning text-warning-foreground"
                >
                  {t("stale")}
                </Badge>
              </dd>
            )}
          </div>
        ))}
      </dl>
    </section>
  );
}

import { cn } from "../lib/utils.ts";
import { Rate, type RateProps } from "./rate.tsx";

export type CorridorSummaryCard = {
  /** Stable key, e.g. "matches" or "home". */
  id: string;
  /** Card caption, e.g. "Матчей" or "П1". */
  title: string;
  rate: RateProps;
};

export type CorridorSummaryProps = {
  /** Accessible name of the card group. */
  label: string;
  /** The matches count card, always first. */
  matches: CorridorSummaryCard;
  /** One card per outcome, with its flat profit. */
  outcomes: readonly CorridorSummaryCard[];
  className?: string;
};

/** Summary cards of an odds corridor; every number on them is a `Rate`. */
export function CorridorSummary({ label, matches, outcomes, className }: CorridorSummaryProps) {
  return (
    <section
      aria-label={label}
      data-slot="corridor-summary"
      className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4", className)}
    >
      {[matches, ...outcomes].map((card) => (
        <div
          key={card.id}
          data-slot="corridor-summary-card"
          className="flex flex-col gap-1 rounded-md border border-border bg-card p-3 text-card-foreground"
        >
          <p className="font-medium text-muted-foreground text-sm">{card.title}</p>
          <Rate {...card.rate} />
        </div>
      ))}
    </section>
  );
}

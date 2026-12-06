import { cn } from "../lib/utils.ts";
import { Rate, type RateProps } from "./rate.tsx";

export type RateCard = {
  /** Stable key, e.g. "matches" or "home". */
  id: string;
  /** Card caption, e.g. "Матчи" or "П1". */
  title: string;
  rate: RateProps;
};

export type RateCardGridProps = {
  /** Accessible name of the card group. */
  label: string;
  /** Cards in display order; every number on them is a `Rate`. */
  cards: readonly RateCard[];
  className?: string | undefined;
};

/** A grid of captioned rate cards, such as an odds corridor summary. */
export function RateCardGrid({ label, cards, className }: RateCardGridProps) {
  return (
    <section
      aria-label={label}
      data-slot="rate-card-grid"
      className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4", className)}
    >
      {cards.map((card) => (
        <div
          key={card.id}
          data-slot="rate-card"
          className="flex flex-col gap-1 rounded-md border border-border bg-card p-3 text-card-foreground"
        >
          <p className="font-medium text-muted-foreground text-sm">{card.title}</p>
          <Rate {...card.rate} />
        </div>
      ))}
    </section>
  );
}

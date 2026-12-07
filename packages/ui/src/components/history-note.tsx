import { History } from "lucide-react";
import { cn } from "../lib/utils.ts";

export type HistoryNoteProps = {
  /** The note, e.g. "История, не прогноз". */
  label: string;
  className?: string | undefined;
};

/** Marks a running-profit chart as past results, not a forecast. */
export function HistoryNote({ label, className }: HistoryNoteProps) {
  return (
    <p
      data-slot="history-note"
      className={cn("inline-flex items-center gap-1 text-muted-foreground text-xs", className)}
    >
      <History aria-hidden="true" className="size-3.5" />
      {label}
    </p>
  );
}

// Shared UI components and design tokens (ADR-003, "Frontend"). Tokens: ./styles/globals.css.
// Exports what apps use; deep imports (./components/*, ./lib/*) reach the rest.
export { Badge } from "./components/badge.tsx";
export { Button } from "./components/button.tsx";
export {
  CorridorSummary,
  type CorridorSummaryCard,
  type CorridorSummaryProps,
} from "./components/corridor-summary.tsx";
export { HistoryNote, type HistoryNoteProps } from "./components/history-note.tsx";
export { Rate, type RateLabels, type RateProps, type RateTone } from "./components/rate.tsx";
export {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./components/table.tsx";
export { ThemeToggle } from "./components/theme-toggle.tsx";
export {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./components/tooltip.tsx";
export { themeInitScript } from "./theme/theme.ts";

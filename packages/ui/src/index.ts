// Shared UI components and design tokens (ADR-003, "Frontend"). Tokens: ./styles/globals.css.
// Exports what apps use; deep imports (./components/*, ./lib/*) reach the rest.
export { Badge } from "./components/badge.tsx";
export { Button } from "./components/button.tsx";
export { HistoryNote } from "./components/history-note.tsx";
export { Rate, type RateProps, type RateTone } from "./components/rate.tsx";
export { type RateCard, RateCardGrid } from "./components/rate-card-grid.tsx";
export {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./components/table.tsx";
export { ThemeToggle } from "./components/theme-toggle.tsx";
export { themeInitScript } from "./theme/theme.ts";

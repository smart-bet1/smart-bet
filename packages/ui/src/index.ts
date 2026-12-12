// Shared UI components and design tokens (ADR-003, "Frontend"). Tokens: ./styles/globals.css.
// Exports what apps use; deep imports (./components/*, ./lib/*) reach the rest.
export { AuthCard } from "./components/auth-card.tsx";
export { Badge } from "./components/badge.tsx";
export { Button } from "./components/button.tsx";
export {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "./components/chart.tsx";
export {
  DataGrid,
  type DataGridCellTone,
  type DataGridColumn,
  type DataGridFilter,
  type DataGridFilterValue,
  type DataGridFilterValues,
  type DataGridLabels,
  type DataGridPagination,
  type DataGridProps,
  type DataGridSelectOption,
  type DataGridSorting,
  type DateRangeFilterValue,
} from "./components/data-grid.tsx";
export {
  DateRangePicker,
  type DateRangePickerLabels,
  type DateRangePickerProps,
  type DayRange,
} from "./components/date-range-picker.tsx";
export { DensityToggle } from "./components/density-toggle.tsx";
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./components/dialog.tsx";
export { Field, FormMessage } from "./components/form-parts.tsx";
export { HistoryNote } from "./components/history-note.tsx";
export { Input } from "./components/input.tsx";
export { Label } from "./components/label.tsx";
export { NativeSelect, NativeSelectOption } from "./components/native-select.tsx";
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
export { Textarea } from "./components/textarea.tsx";
export { ThemeToggle } from "./components/theme-toggle.tsx";
export { type Density, densityInitScript } from "./data-grid/density.ts";
export { themeInitScript } from "./theme/theme.ts";

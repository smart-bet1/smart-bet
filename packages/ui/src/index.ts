// Shared UI components and design tokens (ADR-003, "Frontend"). Tokens: ./styles/globals.css.
// Exports what apps use; deep imports (./components/*, ./lib/*) reach the rest.
export { Badge } from "./components/badge.tsx";
export { Button } from "./components/button.tsx";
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
export { DensityToggle } from "./components/density-toggle.tsx";
export {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./components/table.tsx";
export { ThemeToggle } from "./components/theme-toggle.tsx";
export { DENSITIES, type Density, densityInitScript } from "./data-grid/density.ts";
export { themeInitScript } from "./theme/theme.ts";

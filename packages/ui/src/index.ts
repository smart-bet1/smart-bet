// Shared UI components and design tokens (ADR-003, "Frontend"). Tokens: ./styles/globals.css.
export { Badge, type BadgeProps, badgeVariants } from "./components/badge.tsx";
export { Button, type ButtonProps, buttonVariants } from "./components/button.tsx";
export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  type TableCellProps,
  TableHead,
  TableHeader,
  TableRow,
  type TableRowProps,
  tableCellVariants,
} from "./components/table.tsx";
export { ThemeToggle, type ThemeToggleProps } from "./components/theme-toggle.tsx";
export { cn } from "./lib/utils.ts";
export {
  THEME_PREFERENCES,
  THEME_STORAGE_KEY,
  type ThemePreference,
  themeInitScript,
} from "./theme/theme.ts";

import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils.ts";

// A dense analysis grid: strong header, zebra rows, the analysed match row tinted with the accent.

export function Table({ className, ...props }: ComponentProps<"table">) {
  return (
    <div data-slot="table-container" className="relative w-full overflow-x-auto">
      <table
        data-slot="table"
        className={cn("w-full caption-bottom border-collapse text-sm", className)}
        {...props}
      />
    </div>
  );
}

export function TableHeader({ className, ...props }: ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("bg-header text-header-foreground", className)}
      {...props}
    />
  );
}

export function TableBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody data-slot="table-body" className={className} {...props} />;
}

export type TableRowProps = ComponentProps<"tr"> & {
  /** The row of the match being analysed. */
  current?: boolean;
};

export function TableRow({ className, current = false, ...props }: TableRowProps) {
  return (
    <tr
      data-slot="table-row"
      data-current={current || undefined}
      className={cn(
        "border-border border-b",
        current ? "bg-row-current text-row-current-foreground" : "even:bg-row-alt",
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-8 whitespace-nowrap border-border-strong border-b px-2 text-left align-middle font-semibold",
        className,
      )}
      {...props}
    />
  );
}

export const tableCellVariants = cva("h-8 whitespace-nowrap px-2 align-middle", {
  variants: {
    tone: {
      default: "",
      // A winning outcome: solid fill so it reads at a glance in a dense grid.
      win: "bg-win font-bold text-win-foreground",
      "half-win":
        "bg-half-win font-semibold text-half-win-foreground underline decoration-dashed underline-offset-4",
      "half-loss":
        "bg-half-loss font-semibold text-half-loss-foreground underline decoration-dotted underline-offset-4",
      void: "bg-void text-void-foreground italic",
      positive: "text-positive",
      negative: "text-negative",
    },
    numeric: { true: "text-right", false: "" },
  },
  defaultVariants: { tone: "default", numeric: false },
});

export type TableCellProps = ComponentProps<"td"> & VariantProps<typeof tableCellVariants>;

export function TableCell({ className, tone, numeric, ...props }: TableCellProps) {
  return (
    <td
      data-slot="table-cell"
      className={cn(tableCellVariants({ tone, numeric }), className)}
      {...props}
    />
  );
}

export function TableCaption({ className, ...props }: ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-2 text-muted-foreground text-xs", className)}
      {...props}
    />
  );
}

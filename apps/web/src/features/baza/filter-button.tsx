import type { ReactNode } from "react";

/** A grid cell's name that filters the grid by it; a long name is cut, the title keeps it whole. */
export function FilterButton({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="min-w-0 max-w-full truncate text-left hover:underline focus-visible:underline focus-visible:outline-none"
    >
      {children}
    </button>
  );
}

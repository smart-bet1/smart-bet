import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";

const pageLink = buttonVariants({ variant: "outline", size: "sm" });

export function CursorPager({
  pathname,
  filters,
  cursor,
  nextCursor,
  labels,
}: {
  pathname: "/users" | "/audit" | "/feedback";
  filters?: Readonly<Record<string, string>>;
  cursor: string | undefined;
  nextCursor: string | null;
  labels: { nav: string; first: string; next: string };
}) {
  if (cursor === undefined && nextCursor === null) return null;
  return (
    <nav aria-label={labels.nav} className="flex gap-2">
      {cursor !== undefined && (
        <Link href={filters ? { pathname, query: filters } : pathname} className={pageLink}>
          {labels.first}
        </Link>
      )}
      {nextCursor !== null && (
        <Link href={{ pathname, query: { ...filters, cursor: nextCursor } }} className={pageLink}>
          {labels.next}
        </Link>
      )}
    </nav>
  );
}

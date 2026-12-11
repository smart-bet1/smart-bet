import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SignOutButton } from "../features/access/sign-out-button.tsx";
import { isWebFlagOn } from "../flags.ts";
import { ACCOUNT_PATH, BAZA_PATH, SAVED_FILTERS_PATH } from "../lib/paths.ts";

/** A signed-in page, as the header names it. */
export type AppSection = "baza" | "savedFilters" | "account";

// The header of every signed-in page: the brand, the pages, and signing out. A page renders it
// after its own checks, so a signed-out visitor never sees it; sign-in and other signed-out pages
// do not render it.
export async function AppHeader({ current }: { current: AppSection }) {
  const [t, savedFilters] = await Promise.all([
    getTranslations("AppHeader"),
    // Its link is shown only while the page is on (ADR-004 section 3).
    isWebFlagOn("savedFilters"),
  ]);
  const links: { section: AppSection; href: string }[] = [
    { section: "baza", href: BAZA_PATH },
    ...(savedFilters ? [{ section: "savedFilters" as const, href: SAVED_FILTERS_PATH }] : []),
    { section: "account", href: ACCOUNT_PATH },
  ];
  return (
    <header className="flex items-center gap-6 border-border border-b px-6 py-3">
      <span className="font-semibold text-lg">{t("brand")}</span>
      <nav aria-label={t("navigation")} className="flex flex-1 items-center gap-4 text-sm">
        {links.map(({ section, href }) => (
          <Link
            key={section}
            href={href}
            aria-current={section === current ? "page" : undefined}
            className="text-muted-foreground hover:text-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground"
          >
            {t(`links.${section}`)}
          </Link>
        ))}
      </nav>
      <SignOutButton />
    </header>
  );
}

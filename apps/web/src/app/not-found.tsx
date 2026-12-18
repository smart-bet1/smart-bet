import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { isWebFlagOn } from "../flags.ts";
import { BAZA_PATH } from "../lib/paths.ts";

// Shown for an unknown URL and wherever a page calls notFound() (a flag that is off, a /dev page
// in production). A signed-out visitor following the link is sent to sign in by База itself.

// Titles an unknown URL. A page that calls notFound() streams its layout's metadata instead, so
// the page also renders its own <title>, as Next's default 404 does.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("NotFound");
  return { title: t("title") };
}

export default async function NotFound() {
  // Flags are read per request, never at build time.
  await connection();
  // The link is shown only while every flag База requires is on (ADR-004 section 3).
  const [t, metadata, matchGrid, accounts] = await Promise.all([
    getTranslations("NotFound"),
    getTranslations("Metadata"),
    isWebFlagOn("matchGrid"),
    isWebFlagOn("accounts"),
  ]);
  return (
    <main className="flex flex-col items-start gap-4 p-6">
      {/* The layout's title template does not reach this tag, so it is filled here. */}
      <title>{metadata("pageTitle", { page: t("title") })}</title>
      <h1 className="font-semibold text-2xl">{t("title")}</h1>
      {matchGrid && accounts && (
        <Link href={BAZA_PATH} className="text-primary underline-offset-4 hover:underline">
          {t("toBaza")}
        </Link>
      )}
    </main>
  );
}

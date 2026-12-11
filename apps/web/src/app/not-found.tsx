import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BAZA_PATH } from "../lib/paths.ts";

// Shown for an unknown URL and wherever a page calls notFound() (a flag that is off, a /dev page
// in production). A signed-out visitor following the link is sent to sign in by База itself.

// The metadata titles an unknown URL. A page that calls notFound() streams its layout's metadata
// instead, so the page renders its own <title> as well, as Next's default 404 does.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("NotFound");
  return { title: t("title") };
}

export default async function NotFound() {
  const t = await getTranslations("NotFound");
  return (
    <main className="flex flex-col items-start gap-4 p-6">
      <title>{t("title")}</title>
      <h1 className="font-semibold text-2xl">{t("title")}</h1>
      <Link href={BAZA_PATH} className="text-primary underline-offset-4 hover:underline">
        {t("toBaza")}
      </Link>
    </main>
  );
}

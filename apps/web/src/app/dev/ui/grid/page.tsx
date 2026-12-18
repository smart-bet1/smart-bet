import { DensityToggle, ThemeToggle } from "@smart-bet/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { webConfig } from "../../../../config.ts";
import { DevFeedbackButton } from "../dev-feedback-button.tsx";
import { GridDemo, type GridDemoMode } from "./grid-demo.tsx";

// Development-only showcase of the data grid: both themes, both densities, and a 1,000-row grid.
// ?perf=plain or ?perf=virtual renders only the large grid, for profiling.

function demoMode(perf: string | string[] | undefined): GridDemoMode {
  return perf === "plain" || perf === "virtual" ? perf : "all";
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("DevUiGridPage");
  return { title: t("title") };
}

export default async function DevUiGridPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Read config per request: at build time NODE_ENV is production and API_URL may be unset.
  await connection();
  if (!webConfig().isDevelopment) notFound();
  const t = await getTranslations("DevUiGridPage");
  const tTheme = await getTranslations("DevUiPage");
  const tGrid = await getTranslations("DataGrid");
  const mode = demoMode((await searchParams).perf);

  return (
    <main className="mx-auto flex max-w-[1800px] flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-semibold text-2xl">
          <Link href="/dev/ui" className="text-muted-foreground hover:underline">
            {tTheme("title")}
          </Link>
          {" / "}
          {t("title")}
        </h1>
        <div className="flex flex-wrap gap-2">
          <DensityToggle
            label={tGrid("density.label")}
            optionLabels={{
              compact: tGrid("density.compact"),
              comfortable: tGrid("density.comfortable"),
            }}
          />
          <ThemeToggle
            label={tTheme("themeLabel")}
            optionLabels={{
              system: tTheme("themes.system"),
              light: tTheme("themes.light"),
              dark: tTheme("themes.dark"),
            }}
          />
        </div>
      </header>
      <p className="text-muted-foreground text-sm">{t("randomNote")}</p>
      <GridDemo mode={mode} />
      <DevFeedbackButton />
    </main>
  );
}

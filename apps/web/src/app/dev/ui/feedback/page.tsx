import { ThemeToggle } from "@smart-bet/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { webConfig } from "../../../../config.ts";
import { DevFeedbackButton } from "../dev-feedback-button.tsx";
import { demoSend } from "./demo-send.ts";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("DevUiFeedbackPage");
  return { title: t("title") };
}

// Development-only showcase of the feedback dialog without signing in: sending it reaches the
// server, which answers that nobody is signed in. Signed-in screens show the same button.
export default async function DevUiFeedbackPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Read config per request: at build time NODE_ENV is production and API_URL may be unset.
  await connection();
  if (!webConfig().isDevelopment) notFound();
  const t = await getTranslations("DevUiFeedbackPage");
  const tUi = await getTranslations("DevUiPage");
  // ?send=demo: every send succeeds after a pause, to try the success path without an API.
  const demo = (await searchParams).send === "demo";

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Link href="/dev/ui" className="text-primary text-sm underline-offset-4 hover:underline">
            {t("back")}
          </Link>
          <h1 className="font-semibold text-2xl">{t("title")}</h1>
          <p className="text-muted-foreground text-sm">{t("note")}</p>
        </div>
        <ThemeToggle
          label={tUi("themeLabel")}
          optionLabels={{
            system: tUi("themes.system"),
            light: tUi("themes.light"),
            dark: tUi("themes.dark"),
          }}
        />
      </header>
      <DevFeedbackButton {...(demo ? { send: demoSend } : {})} />
    </main>
  );
}

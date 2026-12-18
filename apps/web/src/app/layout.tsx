import "@smart-bet/ui/globals.css";
import { densityInitScript, themeInitScript } from "@smart-bet/ui";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";
import { SignedInFeedback } from "./signed-in-feedback.tsx";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Metadata");
  return {
    // A page's own title fills the template; a page without one shows the bare site name.
    title: { default: t("title"), template: t("pageTitle", { page: "%s" }) },
    description: t("description"),
  };
}

// Downloaded at build time and served by Next itself: no font CDN at runtime.
const inter = Inter({ subsets: ["latin", "cyrillic"], variable: "--font-inter", display: "swap" });

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The pre-paint theme and density scripts change <html> before React hydrates.
    <html lang="ru" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant from @smart-bet/ui, no user input; it must run before first paint. */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant from @smart-bet/ui, no user input; it must run before first paint. */}
        <script dangerouslySetInnerHTML={{ __html: densityInitScript }} />
      </head>
      <body>
        <NextIntlClientProvider>
          {children}
          <Suspense>
            <SignedInFeedback />
          </Suspense>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

import "@smart-bet/ui/globals.css";
import { themeInitScript } from "@smart-bet/ui";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Smart Bet",
};

// Downloaded at build time and served by Next itself: no font CDN at runtime.
const inter = Inter({ subsets: ["latin", "cyrillic"], variable: "--font-inter", display: "swap" });

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The pre-paint theme script adds a class to <html> before React hydrates.
    <html lang="ru" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant from @smart-bet/ui, no user input; it must run before first paint. */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}

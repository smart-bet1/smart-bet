import {
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ThemeToggle,
} from "@smart-bet/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { webConfig } from "../../../config.ts";

// Development-only showcase of every design token and base component in both themes.

const SURFACES = [
  ["background", "bg-background text-foreground"],
  ["card", "bg-card text-card-foreground"],
  ["popover", "bg-popover text-popover-foreground"],
  ["muted", "bg-muted text-muted-foreground"],
  ["header", "bg-header text-header-foreground"],
  ["row-alt", "bg-row-alt text-foreground"],
  ["row-current", "bg-row-current text-row-current-foreground"],
  ["primary", "bg-primary text-primary-foreground"],
  ["secondary", "bg-secondary text-secondary-foreground"],
  ["accent", "bg-accent text-accent-foreground"],
  ["destructive", "bg-destructive text-destructive-foreground"],
  ["win", "bg-win text-win-foreground font-bold"],
  ["warning", "bg-warning text-warning-foreground"],
] as const;

const TEXTS = [
  ["foreground", "text-foreground"],
  ["muted-foreground", "text-muted-foreground"],
  ["positive", "text-positive"],
  ["negative", "text-negative"],
  ["warning-foreground", "text-warning-foreground"],
] as const;

const LINES = [
  ["border", "border-border"],
  ["border-strong", "border-border-strong"],
  ["input", "border-input"],
  ["ring", "border-ring"],
] as const;

// Variant names double as labels: they are identifiers, not product copy.
const BUTTON_VARIANTS = ["default", "secondary", "outline", "ghost", "destructive"] as const;
const BADGE_VARIANTS = ["default", "secondary", "outline"] as const;
const SIZE_SM = "sm";
const DISABLED = "disabled";

type Outcome = "home" | "draw" | "away";
const ROWS: { id: string; odds: [string, string, string]; won: Outcome; roi: string }[] = [
  { id: "1", odds: ["1.85", "3.60", "4.20"], won: "home", roi: "+12.4%" },
  { id: "2", odds: ["2.10", "3.25", "3.40"], won: "away", roi: "−3.1%" },
  { id: "3", odds: ["1.45", "4.50", "7.00"], won: "home", roi: "+8.0%" },
  { id: "4", odds: ["2.75", "3.10", "2.60"], won: "draw", roi: "−1.6%" },
];
const OUTCOMES: Outcome[] = ["home", "draw", "away"];
const CURRENT_ROW = "3";

type TableCopy = Record<"match" | "home" | "draw" | "away" | "roi", string>;

function ThemePanel({
  theme,
  title,
  copy,
}: {
  theme: "light" | "dark";
  title: string;
  copy: TableCopy;
}) {
  return (
    <section
      className={`${theme} flex flex-col gap-6 rounded-lg border border-border bg-background p-4 text-foreground`}
    >
      <h2 className="font-semibold text-lg">{title}</h2>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {SURFACES.map(([name, className]) => (
          <div
            key={name}
            className={`rounded-md border border-border px-3 py-2 text-sm ${className}`}
          >
            {name}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-4 text-sm">
        {TEXTS.map(([name, className]) => (
          <span key={name} className={className}>
            {name}
          </span>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        {LINES.map(([name, className]) => (
          <span key={name} className={`rounded-md border-2 px-3 py-1 ${className}`}>
            {name}
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {BUTTON_VARIANTS.map((variant) => (
          <Button key={variant} variant={variant}>
            {variant}
          </Button>
        ))}
        <Button size="sm">{SIZE_SM}</Button>
        <Button disabled>{DISABLED}</Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {BADGE_VARIANTS.map((variant) => (
          <Badge key={variant} variant={variant}>
            {variant}
          </Badge>
        ))}
      </div>

      <Table className="border border-border">
        <TableHeader>
          <TableRow>
            <TableHead>{copy.match}</TableHead>
            <TableHead className="text-right">{copy.home}</TableHead>
            <TableHead className="text-right">{copy.draw}</TableHead>
            <TableHead className="text-right">{copy.away}</TableHead>
            <TableHead className="text-right">{copy.roi}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ROWS.map((row) => (
            <TableRow key={row.id} current={row.id === CURRENT_ROW}>
              <TableCell>{row.id}</TableCell>
              {OUTCOMES.map((outcome, i) => (
                <TableCell key={outcome} numeric tone={row.won === outcome ? "win" : "default"}>
                  {row.odds[i]}
                </TableCell>
              ))}
              <TableCell numeric tone={row.roi.startsWith("+") ? "positive" : "negative"}>
                {row.roi}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("DevUiPage");
  return { title: t("title") };
}

export default async function DevUiPage() {
  // Read config per request: at build time NODE_ENV is production and API_URL may be unset.
  await connection();
  if (!webConfig().isDevelopment) notFound();
  const t = await getTranslations("DevUiPage");
  const tGrid = await getTranslations("DevUiGridPage");
  const copy: TableCopy = {
    match: t("match"),
    home: t("home"),
    draw: t("draw"),
    away: t("away"),
    roi: t("roi"),
  };

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-semibold text-2xl">{t("title")}</h1>
          <Link
            href="/dev/ui/rates"
            className="text-primary text-sm underline-offset-4 hover:underline"
          >
            {t("ratesLink")}
          </Link>
          <Link
            href="/dev/ui/grid"
            className="text-primary text-sm underline-offset-4 hover:underline"
          >
            {tGrid("navLabel")}
          </Link>
          <Link
            href="/dev/ui/feedback"
            className="text-primary text-sm underline-offset-4 hover:underline"
          >
            {t("feedbackLink")}
          </Link>
        </div>
        <ThemeToggle
          label={t("themeLabel")}
          optionLabels={{
            system: t("themes.system"),
            light: t("themes.light"),
            dark: t("themes.dark"),
          }}
        />
      </header>
      <div className="grid gap-6 lg:grid-cols-2">
        <ThemePanel theme="light" title={t("light")} copy={copy} />
        <ThemePanel theme="dark" title={t("dark")} copy={copy} />
      </div>
    </main>
  );
}

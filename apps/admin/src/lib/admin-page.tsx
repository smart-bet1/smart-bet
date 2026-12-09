import Link from "next/link";
import type { ReactNode } from "react";

export function AdminPage({
  title,
  back,
  width = "list",
  children,
}: {
  title: string;
  back: { href: "/" | "/feedback"; label: string };
  width?: "list" | "detail";
  children: ReactNode;
}) {
  return (
    <main
      className={`mx-auto flex min-h-dvh ${width === "list" ? "max-w-[1700px]" : "max-w-5xl"} flex-col gap-4 bg-background p-6 text-foreground`}
    >
      <nav aria-label={back.label} className="text-sm">
        <Link href={back.href} className="text-muted-foreground hover:underline">
          {back.label}
        </Link>
      </nav>
      <h1 className="font-semibold text-xl">{title}</h1>
      {children}
    </main>
  );
}

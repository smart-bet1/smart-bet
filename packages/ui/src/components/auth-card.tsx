import type { ReactNode } from "react";

/** The frame of a sign-in, invite or reset screen; the title comes from the app's messages. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
      <section className="w-full max-w-sm rounded-lg border border-border bg-card p-6 text-card-foreground">
        <h1 className="mb-4 font-semibold text-lg">{title}</h1>
        {children}
      </section>
    </main>
  );
}

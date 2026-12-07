"use client";

import { Input, Label } from "@smart-bet/ui";
import type { ComponentProps, ReactNode } from "react";

export function Field({
  id,
  label,
  ...props
}: ComponentProps<"input"> & { id: string; label: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={id} required {...props} />
    </div>
  );
}

export function FormMessage({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={tone === "error" ? "text-negative text-sm" : "text-muted-foreground text-sm"}
    >
      {children}
    </p>
  );
}

import type { ComponentProps, ReactNode } from "react";
import { Input } from "./input.tsx";
import { Label } from "./label.tsx";

/** A required input with its label; the input's name is its id. */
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

/** A form's result: an error is announced as an alert, anything else as a status. */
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

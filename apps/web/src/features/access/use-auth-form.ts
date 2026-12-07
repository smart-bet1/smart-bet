"use client";

import type { AuthResult } from "@smart-bet/web-platform";
import { type FormEvent, useState } from "react";
import type { AuthErrorKey } from "./errors.ts";

type State = { status: "idle" | "pending" | "done" } | { status: "error"; error: AuthErrorKey };

/** Submits form values to an auth call and tracks pending, done and error states. */
export function useAuthForm(
  submit: (values: Record<string, string>) => Promise<AuthResult<AuthErrorKey>>,
  onDone?: () => void,
) {
  const [state, setState] = useState<State>({ status: "idle" });
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const values = Object.fromEntries([...data].map(([key, value]) => [key, String(value)]));
    setState({ status: "pending" });
    const result = await submit(values);
    if (!result.ok) return setState({ status: "error", error: result.error });
    setState({ status: "done" });
    onDone?.();
  };
  return { state, onSubmit, pending: state.status === "pending" };
}

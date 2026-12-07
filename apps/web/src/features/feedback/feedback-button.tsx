"use client";

import {
  FEEDBACK_TEXT_MAX_LENGTH,
  type FeedbackCategory,
  feedbackCategories,
} from "@smart-bet/contracts";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Label,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { type FormEvent, useRef, useState } from "react";
import { reportedFeedbackFilters } from "../../components/use-feedback-filters.ts";
import { sendFeedback } from "./actions.ts";
import { feedbackContext } from "./context.ts";
import type { SendError, SendResult } from "./send.ts";

type Status = { kind: "editing"; error: SendError | null } | { kind: "sending" } | { kind: "sent" };

const EDITING: Status = { kind: "editing", error: null };

type Send = (draft: unknown) => Promise<SendResult>;

/** The "Обратная связь" button and its dialog; the page context is attached when it is sent. */
export function FeedbackButton({
  send = sendFeedback,
}: {
  /** The server action that sends the draft; a dev page substitutes a stand-in. */
  send?: Send;
}) {
  const t = useTranslations("Feedback");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [category, setCategory] = useState<FeedbackCategory | "">("");
  const [status, setStatus] = useState<Status>(EDITING);
  // Read when a send completes, which may be after the dialog was closed.
  const openRef = useRef(false);
  // Live regions stay mounted and are filled, so screen readers announce the change: one in the
  // dialog, and one outside it for a send that completes after the dialog was closed (an open
  // dialog hides the rest of the page from assistive technology).
  const [announcement, setAnnouncement] = useState("");

  const reset = () => {
    setText("");
    setCategory("");
    setStatus(EDITING);
  };

  const onOpenChange = (next: boolean) => {
    openRef.current = next;
    setOpen(next);
    if (next) setAnnouncement("");
    // After a sent report the next one starts empty; an unsent draft is kept.
    else if (status.kind === "sent") reset();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatus({ kind: "sending" });
    let result: SendResult;
    try {
      // Built here, so a page whose filter state cannot be read ends in an error, not "sending".
      const context = feedbackContext({
        pathname: window.location.pathname,
        search: window.location.search,
        dark: document.documentElement.classList.contains("dark"),
        filters: reportedFeedbackFilters(),
        now: new Date(),
      });
      result = await send({ text, category: category === "" ? null : category, context });
    } catch {
      result = { ok: false, error: "unexpected" };
    }
    if (!result.ok) return setStatus({ kind: "editing", error: result.error });
    if (openRef.current) return setStatus({ kind: "sent" });
    setAnnouncement(t("sent"));
    reset();
  };

  return (
    <>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogTrigger asChild>
          <Button variant="outline" className="fixed right-4 bottom-4 z-40 shadow-md">
            {t("open")}
          </Button>
        </DialogTrigger>
        <DialogContent closeLabel={t("close")}>
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
          </DialogHeader>
          <p role="status" className="text-sm empty:sr-only">
            {status.kind === "sent" ? t("sent") : ""}
          </p>
          {status.kind === "sent" ? (
            <DialogFooter>
              <DialogClose asChild>
                <Button>{t("close")}</Button>
              </DialogClose>
            </DialogFooter>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="feedback-text">{t("text")}</Label>
                <Textarea
                  id="feedback-text"
                  required
                  rows={5}
                  maxLength={FEEDBACK_TEXT_MAX_LENGTH}
                  placeholder={t("textPlaceholder")}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="feedback-category">{t("category")}</Label>
                <NativeSelect
                  id="feedback-category"
                  value={category}
                  onChange={(event) => setCategory(event.target.value as FeedbackCategory | "")}
                >
                  <NativeSelectOption value="">{t("categories.none")}</NativeSelectOption>
                  {feedbackCategories.map((value) => (
                    <NativeSelectOption key={value} value={value}>
                      {t(`categories.${value}`)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              {status.kind === "editing" && status.error && (
                <p role="alert" className="text-negative text-sm">
                  {status.error === "invalidText"
                    ? t("errors.invalidText", { max: FEEDBACK_TEXT_MAX_LENGTH })
                    : t(`errors.${status.error}`)}
                </p>
              )}
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">{t("cancel")}</Button>
                </DialogClose>
                <Button type="submit" disabled={status.kind === "sending" || text.trim() === ""}>
                  {status.kind === "sending" ? t("sending") : t("submit")}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

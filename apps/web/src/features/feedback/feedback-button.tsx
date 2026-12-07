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
import { type FormEvent, useState } from "react";
import { reportedFeedbackFilters } from "../../components/use-feedback-filters.ts";
import { sendFeedback } from "./actions.ts";
import { feedbackContext } from "./context.ts";
import type { SendError } from "./send.ts";

type Status = { kind: "editing"; error: SendError | null } | { kind: "sending" } | { kind: "sent" };

const EDITING: Status = { kind: "editing", error: null };

/** The "Обратная связь" button and its dialog; the page context is attached when it is sent. */
export function FeedbackButton() {
  const t = useTranslations("Feedback");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [category, setCategory] = useState<FeedbackCategory | "">("");
  const [status, setStatus] = useState<Status>(EDITING);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    // After a sent report the next one starts empty; an unsent draft is kept.
    if (!next && status.kind === "sent") {
      setText("");
      setCategory("");
      setStatus(EDITING);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatus({ kind: "sending" });
    const result = await sendFeedback({
      text,
      category: category === "" ? null : category,
      context: feedbackContext({
        pathname: window.location.pathname,
        search: window.location.search,
        dark: document.documentElement.classList.contains("dark"),
        filters: reportedFeedbackFilters(),
        now: new Date(),
      }),
    }).catch((): { ok: false; error: SendError } => ({ ok: false, error: "unexpected" }));
    setStatus(result.ok ? { kind: "sent" } : { kind: "editing", error: result.error });
  };

  return (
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
        {status.kind === "sent" ? (
          <>
            <p role="status" className="text-sm">
              {t("sent")}
            </p>
            <DialogFooter>
              <DialogClose asChild>
                <Button>{t("close")}</Button>
              </DialogClose>
            </DialogFooter>
          </>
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
                {t(`errors.${status.error}`, { max: FEEDBACK_TEXT_MAX_LENGTH })}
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
  );
}

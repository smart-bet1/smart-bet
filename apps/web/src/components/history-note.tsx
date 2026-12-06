import { HistoryNote as HistoryNoteView } from "@smart-bet/ui";
import { useTranslations } from "next-intl";

/** The "history, not a forecast" note for running-profit charts. */
export function HistoryNote({ className }: { className?: string }) {
  const t = useTranslations("HistoryNote");
  return <HistoryNoteView label={t("label")} {...(className === undefined ? {} : { className })} />;
}

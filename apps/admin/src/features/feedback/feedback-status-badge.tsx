import type { FeedbackStatus } from "@smart-bet/contracts";
import { Badge } from "@smart-bet/ui";
import { useTranslations } from "next-intl";

export function FeedbackStatusBadge({ status }: { status: FeedbackStatus }) {
  const t = useTranslations("Feedback");
  return (
    <Badge variant={status === "new" ? "secondary" : "outline"}>{t(`statuses.${status}`)}</Badge>
  );
}

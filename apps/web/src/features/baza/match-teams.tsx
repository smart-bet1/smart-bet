import type { MatchGridRow } from "@smart-bet/contracts";
import { useTranslations } from "next-intl";

/**
 * The match cell of the База grid, "home – away": each team is its own button that filters by
 * that team. A long name is cut with an ellipsis; its button's title still holds it whole.
 */
export function MatchTeams({
  row,
  filterByTeam,
}: {
  row: Pick<MatchGridRow, "home" | "away">;
  filterByTeam: (teamId: string) => void;
}) {
  const t = useTranslations("Baza");
  const team = ({ id, name }: MatchGridRow["home"]) => (
    <button
      type="button"
      title={t("filterByTeam", { name })}
      onClick={() => filterByTeam(id)}
      className="min-w-0 truncate text-left hover:underline focus-visible:underline focus-visible:outline-none"
    >
      {name}
    </button>
  );
  return (
    <span className="flex min-w-0">
      {team(row.home)}
      <span className="shrink-0 whitespace-pre"> – </span>
      {team(row.away)}
    </span>
  );
}

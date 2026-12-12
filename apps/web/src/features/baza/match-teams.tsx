import type { MatchGridRow } from "@smart-bet/contracts";
import { useTranslations } from "next-intl";
import { FilterButton } from "./filter-button.tsx";

type Teams = Pick<MatchGridRow, "home" | "away">;

const SEPARATOR = " – ";

/** The match as text, "home – away", as its cell shows it. */
export const matchName = (row: Teams) => `${row.home.name}${SEPARATOR}${row.away.name}`;

/**
 * The match cell of the База grid, "home – away": each team is its own button that filters by
 * that team. A long name is cut with an ellipsis; its button's title still holds it whole.
 */
export function MatchTeams({
  row,
  filterByTeam,
}: {
  row: Teams;
  filterByTeam: (teamId: string) => void;
}) {
  const t = useTranslations("Baza");
  const team = ({ id, name }: MatchGridRow["home"]) => (
    <FilterButton title={t("filterByTeam", { name })} onClick={() => filterByTeam(id)}>
      {name}
    </FilterButton>
  );
  return (
    <span className="flex min-w-0">
      {team(row.home)}
      <span className="shrink-0 whitespace-pre">{SEPARATOR}</span>
      {team(row.away)}
    </span>
  );
}

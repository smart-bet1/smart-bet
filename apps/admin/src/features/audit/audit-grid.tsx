"use client";

import type { AuditRecord } from "@smart-bet/contracts";
import { DataGrid, type DataGridColumn } from "@smart-bet/ui";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { useGridLabels } from "../../i18n/grid-labels.ts";
import { actorOf, changesOf, knownAction, targetOf, timeOf } from "./view.ts";

function useColumns(): readonly DataGridColumn<AuditRecord>[] {
  const t = useTranslations("Audit");
  return useMemo(() => {
    const actor = (record: AuditRecord) => {
      const found = actorOf(record);
      return found.kind === "account" ? found.name : t(`actor.${found.kind}`);
    };
    const action = (record: AuditRecord) => {
      const known = knownAction(record);
      return known ? t(`actions.${known}`) : record.action;
    };
    const targetType = (record: AuditRecord) => {
      const { type } = targetOf(record);
      return type ? t(`targetTypes.${type}`) : record.target.type;
    };
    return [
      {
        id: "at",
        header: t("columns.at"),
        value: (record) => timeOf(record.at),
        width: 180,
      },
      { id: "actor", header: t("columns.actor"), value: actor, width: 240 },
      { id: "action", header: t("columns.action"), value: action, width: 250 },
      {
        id: "target",
        header: t("columns.target"),
        value: (record) => `${targetType(record)} ${targetOf(record).name}`,
        render: (record) => (
          <span className="flex flex-col">
            <span className="text-muted-foreground">{targetType(record)}</span>
            <span>{targetOf(record).name}</span>
          </span>
        ),
        width: 280,
      },
      {
        id: "changes",
        header: t("columns.changes"),
        value: (record) =>
          changesOf(record)
            .map(({ field, before, after }) => `${field}: ${before} → ${after}`)
            .join("; "),
        render: (record) => (
          <ul className="flex flex-col">
            {changesOf(record).map(({ field, before, after }) => (
              <li key={field}>
                <span className="text-muted-foreground">{field}:</span> {before} → {after}
              </li>
            ))}
          </ul>
        ),
        width: 520,
      },
    ];
  }, [t]);
}

const recordKey = (record: AuditRecord) => record.id;

export function AuditGrid({ records }: { records: readonly AuditRecord[] }) {
  const t = useTranslations("Audit");
  const columns = useColumns();
  const labels = useGridLabels(t("list.empty"));
  return (
    <DataGrid
      label={t("gridLabel")}
      columns={columns}
      rows={records}
      getRowId={recordKey}
      labels={labels}
    />
  );
}

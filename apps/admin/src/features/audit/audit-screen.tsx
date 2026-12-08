"use client";

import { type AuditRecord, auditActions } from "@smart-bet/contracts";
import {
  Button,
  DataGrid,
  type DataGridColumn,
  type DataGridLabels,
  Field,
  Label,
  NativeSelect,
  NativeSelectOption,
} from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { formatInstant } from "../../i18n/format.ts";
import type { AuditSearch } from "./api.ts";
import { actorOf, changesOf, knownAction, targetOf } from "./view.ts";

function useGridLabels(): DataGridLabels {
  const t = useTranslations("DataGrid");
  const tAudit = useTranslations("Audit");
  return useMemo(
    () => ({
      selectAll: t("selectAll"),
      dateFrom: t("dateFrom"),
      dateTo: t("dateTo"),
      invalidOddsPrefix: t("invalidOddsPrefix"),
      empty: tAudit("list.empty"),
      pagination: t("pagination"),
      firstPage: t("firstPage"),
      previousPage: t("previousPage"),
      nextPage: t("nextPage"),
      lastPage: t("lastPage"),
    }),
    [t, tAudit],
  );
}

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
        value: (record) => formatInstant(record.at),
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

/** Filters as a plain GET form: the result is a URL that can be reloaded and linked to. */
function Filters({ search }: { search: AuditSearch }) {
  const t = useTranslations("Audit");
  return (
    <form
      method="get"
      action="/audit"
      aria-label={t("filters.label")}
      className="flex flex-wrap items-end gap-3 rounded-lg border border-border p-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="audit-action">{t("filters.action")}</Label>
        <NativeSelect id="audit-action" name="action" defaultValue={search.action ?? ""}>
          <NativeSelectOption value="">{t("filters.anyAction")}</NativeSelectOption>
          {auditActions.map((action) => (
            <NativeSelectOption key={action} value={action}>
              {t(`actions.${action}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {(["actor", "target"] as const).map((key) => (
        <div key={key} className="w-64">
          <Field
            id={`audit-${key}`}
            name={key}
            required={false}
            autoComplete="off"
            label={t(`filters.${key}`)}
            defaultValue={search[key] ?? ""}
          />
        </div>
      ))}
      {(["from", "to"] as const).map((key) => (
        <div key={key} className="w-44">
          <Field
            id={`audit-${key}`}
            name={key}
            type="date"
            required={false}
            label={t(`filters.${key}`)}
            defaultValue={search[key] ?? ""}
          />
        </div>
      ))}
      <Button type="submit">{t("filters.submit")}</Button>
      <Link href="/audit" className={buttonVariants({ variant: "outline" })}>
        {t("filters.reset")}
      </Link>
    </form>
  );
}

const recordKey = (record: AuditRecord) => record.id;

/** The audit log below its title: the filters and one page of records, newest first. */
export function AuditScreen({
  records,
  search,
}: {
  records: readonly AuditRecord[] | null;
  search: AuditSearch;
}) {
  const t = useTranslations("Audit");
  const columns = useColumns();
  const labels = useGridLabels();
  return (
    <div className="flex flex-col gap-4">
      <Filters search={search} />
      {records && (
        <DataGrid
          label={t("gridLabel")}
          columns={columns}
          rows={records}
          getRowId={recordKey}
          labels={labels}
        />
      )}
    </div>
  );
}

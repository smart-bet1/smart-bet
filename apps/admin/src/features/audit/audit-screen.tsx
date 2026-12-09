import { type AuditRecord, auditActions } from "@smart-bet/contracts";
import { Button, Field, Label, NativeSelect, NativeSelectOption } from "@smart-bet/ui";
import { buttonVariants } from "@smart-bet/ui/components/button";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { AuditSearch } from "./api.ts";
import { AuditGrid } from "./audit-grid.tsx";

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

export function AuditScreen({
  records,
  search,
}: {
  records: readonly AuditRecord[] | null;
  search: AuditSearch;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Filters search={search} />
      {records && <AuditGrid records={records} />}
    </div>
  );
}

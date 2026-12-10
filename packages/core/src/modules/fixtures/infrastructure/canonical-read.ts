import { Prisma } from "../../../generated/prisma/client.ts";
import { SOURCE_ORDER } from "../domain/record-choice.ts";

export function canonicalRead(useCollector: boolean) {
  const name = (table: string) =>
    Prisma.raw(`${useCollector ? "odds_read_v1" : "public"}.${table}`);
  const priority = (alias: "p" | "r") =>
    useCollector
      ? Prisma.raw(`${alias}.source_priority`)
      : Prisma.sql`array_position(${[...SOURCE_ORDER]}::text[], ${Prisma.raw(`${alias}.source`)}) - 1`;

  return {
    fixture: name("fixture"),
    championship: name("championship"),
    team: name("team"),
    price: name("odds_price"),
    result: name("fixture_result"),
    importLog: name("collected_capture_import"),
    priority,
  };
}

export type CanonicalRead = ReturnType<typeof canonicalRead>;
